import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/server/crypto";
import * as nvidia from "@/lib/server/nvidia";
import {
  characterNameKey,
  characterSeed,
  type CharacterAppearance,
} from "@/lib/server/translation-core";
import {
  animaginePrompt,
  checkHordeImage,
  compressHordeImage,
  downloadHordeImage,
  fetchHordeResult,
  submitHordeImage,
  HORDE_ANONYMOUS_KEY,
} from "@/lib/server/horde";
import { generateKaggleImage, normalizeKaggleEndpoint } from "@/lib/server/kaggle-images";

/**
 * IA de imagens das cenas: para cada capítulo traduzido, escolhe as
 * 3 cenas mais importantes e bonitas (Nemotron com a chave NVIDIA já
 * salva, só para escolher cenas e escrever os prompts) e gera as
 * imagens no gerador anime especialista (AI Horde / Animagine XL,
 * grátis). Regra do dono em 20/12/2026: só 3 imagens por capítulo,
 * as mais importantes, fiéis ao texto.
 * Pedido de Matheus em 17/12/2026 ("anime, não real"; trocou para o
 * gerador especialista no mesmo dia).
 *
 * O Horde é uma fila assíncrona: cada chamada primeiro recolhe as
 * imagens prontas da fila e depois envia os próximos pedidos. O
 * botão no site repete as chamadas até zerar — fechar a página não
 * perde nada, os pedidos continuam na fila e é só apertar de novo.
 *
 * Exceção do admin (18/12/2026): se o admin cadastrou o endereço
 * do notebook Kaggle dele, esta rota entrega as cenas prontas e o
 * navegador dele gera as imagens na GPU dele (Animagine XL 3.1,
 * sem fila), devolvendo cada imagem para a rota kaggle-store
 * guardar. Se o notebook estiver desligado, o navegador avisa e
 * nada troca de gerador escondido. Para os outros usuários, nada
 * muda.
 */

export const maxDuration = 300;

const TARGET_IMAGES = 3;
// Regra do dono (20/12/2026): só 3 imagens por capítulo — as 3 cenas
// mais importantes e bonitas, fiéis ao texto. Apresentação de
// personagem importante disputa uma dessas 3 vagas (a mais
// importante primeiro), sem passar de 3.
const MAX_SCENES = 3;
/** Capítulos com menos parágrafos que isto são avisos/índices, sem cena ilustrável. */
const MIN_PARAGRAPHS = 3;
/** Quantos pedidos da fila conferir por chamada. */
const MAX_JOB_CHECKS = 12;
/** Tentativas por imagem antes de desistir nesta rodada. */
const MAX_ATTEMPTS = 2;

type Supabase = ReturnType<typeof getServiceSupabase>;

async function authorize(req: Request, novelId: string) {
  const user = await getUserFromRequest(req);
  if (!user) return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase.from("novels").select("*").eq("id", novelId).maybeSingle();
  if (!novel) return { error: NextResponse.json({ error: "Obra não encontrada." }, { status: 404 }) };
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && novel.owner_id !== user.id) {
    return {
      error: NextResponse.json(
        { error: "Só o dono da obra ou o admin podem gerar as imagens das cenas." },
        { status: 403 },
      ),
    };
  }
  if (!isAdmin && novel.admin_locked) {
    return {
      error: NextResponse.json(
        { error: "Esta obra foi arrumada pelo admin e está travada: só ele pode gerar imagens." },
        { status: 403 },
      ),
    };
  }
  return { user, novel, supabase, isAdmin };
}

interface Progress {
  total: number;
  withImages: number;
  /** Capítulos sem cenas ilustráveis (avisos, índices etc.). */
  skipped: number;
  pending: number;
  nextChapter: number | null;
}

/** Marcador de capítulo sem cenas ilustráveis (aviso, índice etc.). */
const NO_SCENES_MARKER = -1;
/**
 * Um capítulo só conta como "sem cenas" depois de 3 tentativas de
 * escolha de cenas vazias: uma resposta vazia isolada da IA não
 * pode aposentar um capítulo de história (foi o que deixou o
 * capítulo 5 sem imagens em 17/12/2026). Marcadores gravados
 * antes da correção da extração (17/12/2026) não contam: aqueles
 * capítulos voltam para a fila.
 */
const NO_SCENES_ATTEMPTS = 3;
const NO_SCENES_CUTOFF = "2026-12-17T18:55:00.000Z";

function markerCountsAsDone(row: {
  horde_id?: string;
  attempts?: number;
  created_at?: string;
}): boolean {
  if (String(row.created_at ?? "") < NO_SCENES_CUTOFF) return false;
  if (row.horde_id === "sem-cenas-definitivo") return true;
  return (row.attempts ?? 0) >= NO_SCENES_ATTEMPTS;
}

async function listChapters(supabase: Supabase, novelId: string) {
  const chapters: { id: string; number: number; is_translated: boolean }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from("chapters")
      .select("id, number, is_translated")
      .eq("novel_id", novelId)
      .order("number", { ascending: true })
      .range(from, from + 999);
    chapters.push(...((data ?? []) as typeof chapters));
    if (!data || data.length < 1000) break;
  }
  return chapters;
}

async function computeProgress(supabase: Supabase, novelId: string): Promise<Progress> {
  // Todos os capítulos contam (traduzidos e originais): as imagens
  // aparecem nas duas versões de leitura.
  const chapters = await listChapters(supabase, novelId);
  const counts = new Map<string, number>();
  const marked = new Set<string>();
  const ids = chapters.map((c) => c.id);
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase
      .from("chapter_images")
      .select("chapter_id")
      .in("chapter_id", ids.slice(i, i + 200));
    for (const row of data ?? []) {
      counts.set(row.chapter_id, (counts.get(row.chapter_id) ?? 0) + 1);
    }
  }
  const { data: markers } = await supabase
    .from("image_jobs")
    .select("chapter_id, attempts, horde_id, created_at")
    .eq("novel_id", novelId)
    .eq("paragraph_index", NO_SCENES_MARKER);
  for (const row of markers ?? []) {
    if (markerCountsAsDone(row)) {
      marked.add(row.chapter_id as string);
    }
  }
  let withImages = 0;
  let skipped = 0;
  let doneChapters = 0;
  let nextChapter: number | null = null;
  for (const chapter of chapters) {
    const count = counts.get(chapter.id) ?? 0;
    if (count >= 1) withImages++;
    if (marked.has(chapter.id)) {
      skipped++;
      doneChapters++;
    } else if (count >= MAX_SCENES) {
      doneChapters++;
    } else if (nextChapter === null) {
      nextChapter = chapter.number;
    }
  }
  return {
    total: chapters.length,
    withImages,
    skipped,
    pending: chapters.length - doneChapters,
    nextChapter,
  };
}

interface ImageJob {
  id: string;
  chapter_id: string;
  paragraph_index: number;
  horde_id: string;
  prompt: string;
  seed: number | null;
  attempts: number;
}

/** Chave do AI Horde: a do usuário primeiro, depois doadas; senão anônima. */
async function hordeKeyFor(supabase: Supabase, userId: string): Promise<string> {
  const { data: credentials } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("provider", "aihorde")
    .eq("consent", true)
    .is("revoked_at", null)
    .order("last_used_at", { ascending: true, nullsFirst: true });
  const candidates = [
    ...(credentials ?? []).filter((c) => c.user_id === userId),
    ...(credentials ?? []).filter((c) => c.user_id !== userId),
  ];
  for (const credential of candidates) {
    try {
      return decryptSecret(credential.encrypted_key as string);
    } catch {
      // tenta a próxima
    }
  }
  return HORDE_ANONYMOUS_KEY;
}

/**
 * Endereço do notebook Kaggle do admin (só a linha dele, nunca
 * doada): devolve o endereço normalizado ou null se ele não
 * cadastrou. Quem chama decide o uso — aqui, só o admin gera na
 * GPU dele.
 */
async function kaggleEndpointFor(
  supabase: Supabase,
  userId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("api_credentials")
    .select("encrypted_key")
    .eq("provider", "kaggle")
    .eq("user_id", userId)
    .eq("consent", true)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  try {
    return normalizeKaggleEndpoint(decryptSecret(data.encrypted_key as string));
  } catch {
    return null;
  }
}

/**
 * Recolhe as imagens prontas da fila: baixa, guarda no capítulo e
 * apaga o pedido. Pedido falhado/censurado tenta de novo com outra
 * seed (até MAX_ATTEMPTS). Devolve quantas imagens entraram e a
 * maior espera estimada entre os pedidos restantes.
 */
async function collectFinishedJobs(
  supabase: Supabase,
  novel: { id: string; owner_id: string },
  hordeKey: string,
): Promise<{ generated: number; waitEstimateSeconds: number }> {
  const { data: jobs } = await supabase
    .from("image_jobs")
    .select("*")
    .eq("novel_id", novel.id)
    .gte("paragraph_index", 0)
    .order("created_at", { ascending: true })
    .limit(MAX_JOB_CHECKS);
  let generated = 0;
  let waitEstimateSeconds = 0;
  for (const job of (jobs ?? []) as ImageJob[]) {
    let check;
    try {
      check = await checkHordeImage(hordeKey, job.horde_id);
    } catch {
      continue; // fila instável agora; tenta na próxima chamada
    }
    if (!check.done && !check.faulted) {
      waitEstimateSeconds = Math.max(waitEstimateSeconds, check.waitTimeSeconds);
      continue;
    }
    let stored = false;
    if (check.done && !check.faulted) {
      const result = await fetchHordeResult(hordeKey, job.horde_id).catch(() => null);
      if (result && !result.censored) {
        try {
          const downloaded = await downloadHordeImage(result.imageUrl);
          const { buffer: image, ext, contentType } =
            await compressHordeImage(downloaded);
          const path = `${novel.owner_id}/${novel.id}/${job.chapter_id}/${job.paragraph_index}.${ext}`;
          const { error: upError } = await supabase.storage
            .from("chapter-images")
            .upload(path, image, { contentType, upsert: true });
          if (upError) throw new Error(upError.message);
          await supabase.from("chapter_images").upsert(
            {
              chapter_id: job.chapter_id,
              paragraph_index: job.paragraph_index,
              image_url: path,
              prompt: job.prompt,
              model: `${result.model} (AI Horde, grátis)`,
            },
            { onConflict: "chapter_id,paragraph_index" },
          );
          stored = true;
          generated++;
        } catch {
          stored = false;
        }
      }
    }
    if (stored) {
      await supabase.from("image_jobs").delete().eq("id", job.id);
    } else if (job.attempts + 1 < MAX_ATTEMPTS) {
      // Falhou ou foi censurada: tenta de novo com outra seed.
      try {
        const nextSeed = job.seed != null ? job.seed + 1 : undefined;
        const submitted = await submitHordeImage(hordeKey, job.prompt, nextSeed);
        await supabase
          .from("image_jobs")
          .update({
            horde_id: submitted.id,
            seed: nextSeed ?? null,
            attempts: job.attempts + 1,
          })
          .eq("id", job.id);
      } catch {
        await supabase.from("image_jobs").delete().eq("id", job.id);
      }
    } else {
      await supabase.from("image_jobs").delete().eq("id", job.id);
    }
  }
  return { generated, waitEstimateSeconds };
}

async function pendingJobCount(supabase: Supabase, novelId: string): Promise<number> {
  const { count } = await supabase
    .from("image_jobs")
    .select("id", { count: "exact", head: true })
    .eq("novel_id", novelId)
    .gte("paragraph_index", 0);
  return count ?? 0;
}

export async function GET(req: Request) {
  const novelId = new URL(req.url).searchParams.get("novelId");
  if (!novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const auth = await authorize(req, novelId);
  if ("error" in auth && auth.error) return auth.error;
  const progress = await computeProgress(auth.supabase!, novelId);
  const pendingJobs = await pendingJobCount(auth.supabase!, novelId);
  const kaggleEndpoint = auth.isAdmin
    ? await kaggleEndpointFor(auth.supabase!, auth.user!.id)
    : null;
  return NextResponse.json({
    progress,
    pendingJobs,
    provider: kaggleEndpoint ? "kaggle" : "aihorde",
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    dryRun?: boolean;
    /** Refaz as imagens deste capítulo (apaga as atuais e gera de novo). */
    regenerateChapter?: number;
    /** Devolve quantas imagens este capítulo já tem (para o "refazer" saber quando completou). */
    watchChapter?: number;
    /** Testa só a escolha de cenas deste capítulo e devolve o resultado (diagnóstico). */
    debugChapter?: number;
  };
  if (!body.novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const auth = await authorize(req, body.novelId);
  if ("error" in auth && auth.error) return auth.error;
  const { novel, supabase, user, isAdmin } = auth as {
    novel: { id: string; owner_id: string };
    supabase: Supabase;
    user: { id: string };
    isAdmin: boolean;
  };

  const hordeKey = await hordeKeyFor(supabase, user.id);
  // GPU do Kaggle: só quando o próprio admin aperta o botão e tem
  // o endereço do notebook salvo. Sem endereço, segue o Horde.
  const kaggleEndpoint = isAdmin ? await kaggleEndpointFor(supabase, user.id) : null;
  const provider = kaggleEndpoint ? "kaggle" : "aihorde";

  // Limpeza única: imagens que não vieram do gerador anime atual
  // (gerador antigo, com marca d'água e estilo inconsistente) saem
  // para o AI Horde refazer esses capítulos no estilo certo.
  if (!body.dryRun) {
    const { data: novelChapters } = await supabase
      .from("chapters")
      .select("id")
      .eq("novel_id", novel.id);
    const chapterIds = (novelChapters ?? []).map((c) => c.id as string);
    if (chapterIds.length > 0) {
      // Em levas de 100 capítulos: lista grande de ids estoura a consulta.
      const allNovelImages: { id: string; image_url: string; model: string | null }[] = [];
      for (let i = 0; i < chapterIds.length; i += 100) {
        const { data: batch } = await supabase
          .from("chapter_images")
          .select("id, image_url, model")
          .in("chapter_id", chapterIds.slice(i, i + 100))
          .limit(1000);
        allNovelImages.push(...(batch ?? []));
      }
      const oldImages = allNovelImages
        .filter((i) => {
          const model = String(i.model ?? "").toLowerCase();
          // Imagens do Horde e do Kaggle (GPU do admin) são do
          // gerador anime atual e ficam; só o gerador antigo sai.
          return !model.includes("ai horde") && !model.includes("kaggle");
        })
        .slice(0, 50);
      if (oldImages.length > 0) {
        const paths = oldImages
          .map((i) => i.image_url as string)
          .filter((p) => !/^https?:\/\//.test(p));
        if (paths.length) await supabase.storage.from("chapter-images").remove(paths);
        await supabase
          .from("chapter_images")
          .delete()
          .in("id", oldImages.map((i) => i.id as string));
      }
    }
  }

  // 1) Recolhe o que já ficou pronto na fila.
  let generated = 0;
  let waitEstimateSeconds = 0;
  if (!body.dryRun) {
    const collected = await collectFinishedJobs(supabase, novel, hordeKey);
    generated = collected.generated;
    waitEstimateSeconds = collected.waitEstimateSeconds;
  }

  // Todos os capítulos (traduzidos e originais): as imagens ficam
  // no capítulo e aparecem nas duas versões de leitura.
  const chapters = await listChapters(supabase, novel.id);

  // Imagens prontas + pedidos na fila por capítulo.
  // (Em levas de 100: lista com centenas de ids estoura a consulta.)
  const allImages: { chapter_id: string; paragraph_index: number }[] = [];
  for (let i = 0; i < chapters.length; i += 100) {
    const { data: batch } = await supabase
      .from("chapter_images")
      .select("chapter_id, paragraph_index")
      .in("chapter_id", chapters.slice(i, i + 100).map((c) => c.id))
      .limit(1000);
    allImages.push(...(batch ?? []));
  }
  const { data: allJobs } = await supabase
    .from("image_jobs")
    .select("chapter_id, paragraph_index, attempts, horde_id, created_at")
    .eq("novel_id", novel.id);
  const coveredByChapter = new Map<string, Set<number>>();
  const markedChapters = new Set<string>();
  for (const row of [...(allImages ?? []), ...(allJobs ?? [])]) {
    if ((row.paragraph_index as number) === NO_SCENES_MARKER) {
      if (markerCountsAsDone(row as { horde_id?: string; attempts?: number; created_at?: string })) {
        markedChapters.add(row.chapter_id as string);
      }
      continue;
    }
    const set = coveredByChapter.get(row.chapter_id) ?? new Set<number>();
    set.add(row.paragraph_index as number);
    coveredByChapter.set(row.chapter_id, set);
  }

  let candidates: typeof chapters;
  if (body.regenerateChapter) {
    const found = chapters.find((c) => c.number === body.regenerateChapter) ?? null;
    if (!found) {
      return NextResponse.json(
        { error: `Capítulo ${body.regenerateChapter} não encontrado nesta obra.` },
        { status: 404 },
      );
    }
    if (!body.dryRun) {
      const { data: oldImages } = await supabase
        .from("chapter_images")
        .select("image_url")
        .eq("chapter_id", found.id);
      const paths = (oldImages ?? [])
        .map((i) => i.image_url as string)
        .filter((p) => !/^https?:\/\//.test(p));
      if (paths.length) await supabase.storage.from("chapter-images").remove(paths);
      await supabase.from("chapter_images").delete().eq("chapter_id", found.id);
      await supabase.from("image_jobs").delete().eq("chapter_id", found.id);
      coveredByChapter.set(found.id, new Set());
      markedChapters.delete(found.id);
    }
    candidates = [found];
  } else {
    candidates = chapters.filter(
      (c) =>
        !markedChapters.has(c.id) &&
        (coveredByChapter.get(c.id)?.size ?? 0) < MAX_SCENES,
    );
  }

  const progressBefore = await computeProgress(supabase, novel.id);
  if (candidates.length === 0) {
    const pendingJobs = await pendingJobCount(supabase, novel.id);
    return NextResponse.json({
      done: pendingJobs === 0,
      generated,
      submitted: 0,
      pendingJobs,
      waitEstimateSeconds,
      progress: progressBefore,
      provider,
    });
  }

  // 2) Escolhe as cenas do capítulo alvo (chave NVIDIA salva).
  const { data: credentials } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("provider", "nvidia")
    .eq("consent", true)
    .is("revoked_at", null)
    .order("last_used_at", { ascending: true, nullsFirst: true });
  const candidatesCred = [
    ...(credentials ?? []).filter((c) => c.user_id === user.id),
    ...(credentials ?? []).filter((c) => c.user_id !== user.id),
  ];
  if (candidatesCred.length === 0) {
    return NextResponse.json(
      {
        error:
          "Para escolher as cenas importantes, o site usa sua chave NVIDIA já salva. Cadastre a sua em Tradução (menu ⋮) e tente de novo. As imagens em si são grátis.",
      },
      { status: 400 },
    );
  }

  const { data: savedCharacters } = await supabase
    .from("novel_characters")
    .select("name, appearance, reference_image_url")
    .eq("novel_id", novel.id);
  const knownCharacters: CharacterAppearance[] = (savedCharacters ?? []).map((c) => ({
    name: c.name as string,
    appearance: c.appearance as string,
  }));
  const referenceByKey = new Map<string, string>();
  for (const c of savedCharacters ?? []) {
    if (c.reference_image_url) {
      referenceByKey.set(characterNameKey(c.name as string), c.reference_image_url as string);
    }
  }
  const { data: savedLocations } = await supabase
    .from("novel_locations")
    .select("name, description")
    .eq("novel_id", novel.id);
  const knownLocations = (savedLocations ?? []).map((l) => ({
    name: l.name as string,
    description: l.description as string,
  }));
  const locationByKey = new Map<string, string>();
  for (const l of knownLocations) locationByKey.set(characterNameKey(l.name), l.description);

  // Diagnóstico: testa só a escolha de cenas de um capítulo.
  if (body.debugChapter) {
    const debugTarget = chapters.find((c) => c.number === body.debugChapter) ?? chapters[0];
    if (!debugTarget) {
      return NextResponse.json({ error: "Capítulo não encontrado." }, { status: 404 });
    }
    const { data: row } = await supabase
      .from("chapters")
      .select("translated_text, original_text")
      .eq("id", debugTarget.id)
      .maybeSingle();
    const text =
      debugTarget.is_translated && row?.translated_text
        ? (row.translated_text as string)
        : ((row?.original_text as string) ?? "");
    const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim());
    let debugScenes: { paragraphIndex: number; prompt: string; characters: string[] }[] = [];
    let debugError = "";
    for (const cred of candidatesCred) {
      try {
        const apiKey = decryptSecret(cred.encrypted_key as string);
        const result = await nvidia.extractImportantScenes(apiKey, text, knownCharacters, MAX_SCENES, knownLocations);
        debugScenes = result.scenes;
        debugError = "";
        break;
      } catch (err) {
        debugError = err instanceof Error ? err.message : String(err);
      }
    }
    return NextResponse.json({
      debug: {
        chapterNumber: debugTarget.number,
        paragraphs: paragraphs.length,
        scenes: debugScenes,
        error: debugError,
      },
    });
  }

  let scenes: { paragraphIndex: number; prompt: string; characters: string[]; location?: string }[] = [];
  let foundCharacters: CharacterAppearance[] = [];
  let foundLocations: { name: string; description: string }[] = [];
  let sceneError = "";
  let target: (typeof chapters)[number] | null = null;

  const markNoScenes = async (chapterId: string, definitive = false) => {
    if (body.dryRun) return;
    const { data: existing } = await supabase
      .from("image_jobs")
      .select("attempts")
      .eq("chapter_id", chapterId)
      .eq("paragraph_index", NO_SCENES_MARKER)
      .maybeSingle();
    const attempts = definitive
      ? NO_SCENES_ATTEMPTS
      : Math.min(NO_SCENES_ATTEMPTS, ((existing?.attempts as number) ?? 0) + 1);
    await supabase.from("image_jobs").upsert(
      {
        novel_id: novel.id,
        chapter_id: chapterId,
        paragraph_index: NO_SCENES_MARKER,
        horde_id: definitive ? "sem-cenas-definitivo" : "sem-cenas",
        prompt: "",
        seed: null,
        attempts,
      },
      { onConflict: "chapter_id,paragraph_index" },
    );
  };

  // Percorre os capítulos candidatos: traduzido usa a tradução;
  // original usa o texto original (a IA entende o idioma e escreve
  // os prompts em inglês). Capítulo curto ou sem cenas ganha o
  // marcador e a fila segue para o próximo.
  for (const candidate of candidates.slice(0, 6)) {
    const { data: row } = await supabase
      .from("chapters")
      .select("translated_text, original_text")
      .eq("id", candidate.id)
      .maybeSingle();
    const text =
      candidate.is_translated && row?.translated_text
        ? (row.translated_text as string)
        : ((row?.original_text as string) ?? "");
    const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim());
    if (paragraphs.length < MIN_PARAGRAPHS) {
      await markNoScenes(candidate.id, true);
      continue;
    }
    sceneError = "";
    for (const credential of candidatesCred) {
      try {
        const apiKey = decryptSecret(credential.encrypted_key as string);
        const result = await nvidia.extractImportantScenes(
          apiKey,
          text,
          knownCharacters,
          MAX_SCENES,
          knownLocations,
        );
        scenes = result.scenes;
        foundCharacters = result.characters;
        foundLocations = result.locations;
        if (scenes.length > 0) break;
      } catch (err) {
        sceneError = err instanceof Error ? err.message : "falhou";
      }
    }
    if (scenes.length > 0) {
      const coveredHere = coveredByChapter.get(candidate.id) ?? new Set<number>();
      const hasNewScene = scenes.some((s) => !coveredHere.has(s.paragraphIndex));
      if (!hasNewScene) {
        // A IA só achou cenas que já têm imagem/pedido: capítulo
        // completo com o que tem (ex.: capítulo curto com 1 cena).
        await markNoScenes(candidate.id, true);
        scenes = [];
        continue;
      }
      target = candidate;
      break;
    }
    if (sceneError) {
      // Falha da IA neste capítulo: pula para o próximo candidato
      // nesta rodada (sem marcar o capítulo como sem cenas).
      continue;
    }
    await markNoScenes(candidate.id);
  }

  if (!target) {
    const progress = await computeProgress(supabase, novel.id);
    const pendingJobs = await pendingJobCount(supabase, novel.id);
    return NextResponse.json({
      done: progress.pending === 0 && pendingJobs === 0,
      chapterNumber: progress.nextChapter,
      generated,
      submitted: 0,
      pendingJobs,
      waitEstimateSeconds,
      progress,
      ...(sceneError
        ? { sceneError: `A IA de cenas falhou nesta rodada e vai tentar de novo. (${sceneError.slice(0, 120)})` }
        : {}),
    });
  }

  const appearanceByKey = new Map<string, CharacterAppearance>();
  for (const c of knownCharacters) appearanceByKey.set(characterNameKey(c.name), c);
  for (const c of foundCharacters) {
    const key = characterNameKey(c.name);
    const current = appearanceByKey.get(key);
    if (!current || c.appearance.length > current.appearance.length) {
      appearanceByKey.set(key, c);
    }
  }
  if (foundCharacters.length > 0 && !body.dryRun) {
    for (const c of foundCharacters) {
      const key = characterNameKey(c.name);
      const best = appearanceByKey.get(key);
      if (!best) continue;
      await supabase.from("novel_characters").upsert(
        {
          novel_id: novel.id,
          name: best.name,
          name_key: key,
          appearance: best.appearance,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "novel_id,name_key" },
      );
    }
  }
  // Lugares: a descrição salva nunca muda (consistência); só
  // entram lugares novos.
  if (foundLocations.length > 0 && !body.dryRun) {
    for (const l of foundLocations) {
      const key = characterNameKey(l.name);
      if (locationByKey.has(key)) continue;
      locationByKey.set(key, l.description);
      await supabase.from("novel_locations").upsert(
        {
          novel_id: novel.id,
          name: l.name,
          name_key: key,
          description: l.description,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "novel_id,name_key", ignoreDuplicates: true },
      );
    }
  }
  if (body.dryRun) {
    return NextResponse.json({
      dryRun: true,
      chapterNumber: target.number,
      scenes,
      characters: foundCharacters,
      progress: progressBefore,
    });
  }

  // 3) Envia à fila as cenas que ainda faltam neste capítulo.
  const covered = coveredByChapter.get(target.id) ?? new Set<number>();
  const needed = scenes
    .filter((s) => !covered.has(s.paragraphIndex))
    .slice(0, MAX_SCENES - covered.size);

  // GPU do admin: o servidor entrega as cenas prontas (prompt com
  // a aparência salva + seed do personagem) e o navegador do
  // admin gera direto no notebook e devolve as imagens para
  // guardar (rota kaggle-store). O túnel do Kaggle bloqueia
  // chamadas de servidor (403 medido em 18/12/2026), mas aceita o
  // aparelho dele — é o mesmo caminho que já funciona na Theuz AI.
  if (kaggleEndpoint) {
    const { count: currentImages } = await supabase
      .from("chapter_images")
      .select("id", { count: "exact", head: true })
      .eq("chapter_id", target.id);
    // No "refazer", só gera o capítulo vigiado; se a fila já
    // passou dele, ele completou — devolve o estado sem gerar
    // outro capítulo por engano.
    if (body.watchChapter && target.number !== body.watchChapter) {
      const { data: watched } = await supabase
        .from("chapters")
        .select("id")
        .eq("novel_id", novel.id)
        .eq("number", body.watchChapter)
        .maybeSingle();
      let watchCount = 0;
      if (watched) {
        const { count } = await supabase
          .from("chapter_images")
          .select("id", { count: "exact", head: true })
          .eq("chapter_id", watched.id);
        watchCount = count ?? 0;
      }
      return NextResponse.json({
        done: progressBefore.pending === 0,
        chapterNumber: target.number,
        chapterImages: currentImages ?? 0,
        watchChapterImages: watchCount,
        generated,
        submitted: 0,
        pendingJobs: await pendingJobCount(supabase, novel.id),
        waitEstimateSeconds,
        progress: progressBefore,
        provider,
      });
    }
    // Retratos de referência: personagem principal sem retrato
    // ganha um agora (gerado na GPU do admin com a aparência salva
    // e seed fixa). Todas as cenas dele reusam esse retrato como
    // referência visual — é o que mantém o mesmo rosto sempre.
    {
      const mains = new Map<string, CharacterAppearance>();
      for (const scene of needed) {
        const first = scene.characters[0];
        if (!first) continue;
        const key = characterNameKey(first);
        const sheet = appearanceByKey.get(key);
        if (sheet && !referenceByKey.has(key)) mains.set(key, sheet);
      }
      let portraitsMade = 0;
      for (const [key, sheet] of mains) {
        if (portraitsMade >= 2) break;
        try {
          const portraitPrompt =
            `masterpiece, best quality, newest, absurdres, highres, ultra-detailed, semi-realistic anime, japanese manga anime art style, clean lineart, glossy skin with shiny highlights, detailed hair strands, vibrant saturated colors, intricate details, soft bright lighting, character portrait, upper body, looking at viewer, neutral expression, plain soft background, ${sheet.name}: ${sheet.appearance}. Sharp focus, detailed eyes, beautiful detailed face and hair.`;
          const raw = await generateKaggleImage(
            kaggleEndpoint,
            portraitPrompt,
            characterSeed(novel.id, sheet.name),
          );
          const { buffer: image, ext, contentType } = await compressHordeImage(raw);
          const path = `${novel.owner_id}/${novel.id}/characters/${key}.${ext}`;
          const { error: upError } = await supabase.storage
            .from("chapter-images")
            .upload(path, image, { contentType, upsert: true });
          if (upError) continue;
          await supabase
            .from("novel_characters")
            .update({ reference_image_url: path, updated_at: new Date().toISOString() })
            .eq("novel_id", novel.id)
            .eq("name_key", key);
          referenceByKey.set(key, path);
          portraitsMade++;
        } catch {
          // Retrato falhou nesta rodada: a cena gera só com as
          // tags fixas e o retrato tenta de novo na próxima.
        }
      }
    }
    const kaggleScenes = needed.map((scene) => {
      const names =
        scene.characters.length > 0
          ? scene.characters
          : [...appearanceByKey.values()]
              .filter((c) => scene.prompt.toLowerCase().includes(c.name.toLowerCase()))
              .map((c) => c.name);
      const cast = names
        .map((name) => appearanceByKey.get(characterNameKey(name)))
        .filter((c): c is CharacterAppearance => Boolean(c));
      // Seed FIXA por personagem + posição da cena: a mesma cena
      // sempre gera com a mesma base (antes mudava a cada minuto e
      // o personagem trocava de rosto).
      const seed = names[0]
        ? characterSeed(novel.id, names[0]) + scene.paragraphIndex
        : undefined;
      const locationDescription = scene.location
        ? (locationByKey.get(characterNameKey(scene.location)) ?? "")
        : "";
      const referenceImagePath = names[0]
        ? (referenceByKey.get(characterNameKey(names[0])) ?? null)
        : null;
      return {
        paragraphIndex: scene.paragraphIndex,
        prompt: animaginePrompt(scene.prompt, cast, locationDescription),
        seed: seed ?? null,
        referenceImagePath,
      };
    });
    return NextResponse.json({
      done: false,
      chapterNumber: target.number,
      chapterImages: currentImages ?? 0,
      watchChapterImages: body.watchChapter ? (currentImages ?? 0) : null,
      generated,
      submitted: 0,
      pendingJobs: await pendingJobCount(supabase, novel.id),
      waitEstimateSeconds,
      progress: progressBefore,
      provider,
      kaggleDirect: {
        endpoint: kaggleEndpoint,
        chapterId: target.id,
        scenes: kaggleScenes,
      },
    });
  }

  let submitted = 0;
  let submitError = "";
  for (const scene of needed) {
    const names =
      scene.characters.length > 0
        ? scene.characters
        : [...appearanceByKey.values()]
            .filter((c) => scene.prompt.toLowerCase().includes(c.name.toLowerCase()))
            .map((c) => c.name);
    const cast = names
      .map((name) => appearanceByKey.get(characterNameKey(name)))
      .filter((c): c is CharacterAppearance => Boolean(c));
    const prompt = animaginePrompt(scene.prompt, cast);
    // Seed do personagem + variação por rodada: se um pedido falhar
    // na fila, o reenvio não repete exatamente a mesma combinação
    // (prompt+seed idênticos podem falhar em loop no gerador).
    const seed = names[0]
      ? characterSeed(novel.id, names[0]) + (Math.floor(Date.now() / 60_000) % 500)
      : undefined;
    try {
      const result = await submitHordeImage(hordeKey, prompt, seed);
      const { error: jobError } = await supabase.from("image_jobs").upsert(
        {
          novel_id: novel.id,
          chapter_id: target.id,
          paragraph_index: scene.paragraphIndex,
          horde_id: result.id,
          prompt,
          seed: seed ?? null,
          attempts: 0,
        },
        { onConflict: "chapter_id,paragraph_index" },
      );
      if (jobError) throw new Error(jobError.message);
      submitted++;
    } catch (err) {
      submitError = err instanceof Error ? err.message : "falhou";
    }
  }

  const progress = await computeProgress(supabase, novel.id);
  const pendingJobs = await pendingJobCount(supabase, novel.id);
  const { count: chapterImages } = await supabase
    .from("chapter_images")
    .select("id", { count: "exact", head: true })
    .eq("chapter_id", target.id);
  if (submitted === 0 && generated === 0 && pendingJobs === 0 && submitError) {
    return NextResponse.json(
      {
        error: kaggleEndpoint
          ? `A geração na sua GPU do Kaggle falhou agora. Confira se o notebook continua ligado e tente de novo. (${submitError.slice(0, 140)})`
          : `O gerador anime não aceitou o pedido agora. Tente de novo em alguns minutos. (${submitError.slice(0, 140)})`,
        generated,
        submitted,
        pendingJobs,
        progress,
        provider,
      },
      { status: 502 },
    );
  }
  let watchChapterImages: number | null = null;
  if (body.watchChapter) {
    const { data: watched } = await supabase
      .from("chapters")
      .select("id")
      .eq("novel_id", novel.id)
      .eq("number", body.watchChapter)
      .maybeSingle();
    if (watched) {
      const { count } = await supabase
        .from("chapter_images")
        .select("id", { count: "exact", head: true })
        .eq("chapter_id", watched.id);
      watchChapterImages = count ?? 0;
    }
  }
  return NextResponse.json({
    done: progress.pending === 0 && pendingJobs === 0,
    chapterNumber: target.number,
    chapterImages: chapterImages ?? 0,
    watchChapterImages,
    generated,
    submitted,
    pendingJobs,
    waitEstimateSeconds,
    progress,
    provider,
    ...(submitError
      ? { submitError: `Uma cena falhou nesta rodada e vai tentar de novo. (${submitError.slice(0, 120)})` }
      : {}),
  });
}
