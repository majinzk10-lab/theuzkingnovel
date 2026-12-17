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
  downloadHordeImage,
  fetchHordeResult,
  hordeImageExtension,
  submitHordeImage,
  HORDE_ANONYMOUS_KEY,
  HORDE_MODEL,
} from "@/lib/server/horde";

/**
 * IA de imagens das cenas: para cada capítulo traduzido, escolhe as
 * 2 cenas importantes (Nemotron com a chave NVIDIA já salva, só para
 * escolher cenas e escrever os prompts) e gera as imagens no
 * gerador anime especialista (AI Horde / Animagine XL, grátis).
 * Pedido de Matheus em 17/12/2026 ("anime, não real"; trocou para o
 * gerador especialista no mesmo dia).
 *
 * O Horde é uma fila assíncrona: cada chamada primeiro recolhe as
 * imagens prontas da fila e depois envia os próximos pedidos. O
 * botão no site repete as chamadas até zerar — fechar a página não
 * perde nada, os pedidos continuam na fila e é só apertar de novo.
 */

export const maxDuration = 300;

const TARGET_IMAGES = 2;
const MIN_PARAGRAPHS = 8;
/** Quantos pedidos da fila conferir por chamada. */
const MAX_JOB_CHECKS = 6;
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
  translated: number;
  withImages: number;
  pending: number;
  nextChapter: number | null;
}

async function computeProgress(supabase: Supabase, novelId: string): Promise<Progress> {
  const chapters: { id: string; number: number }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from("chapters")
      .select("id, number")
      .eq("novel_id", novelId)
      .eq("is_translated", true)
      .order("number", { ascending: true })
      .range(from, from + 999);
    chapters.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const counts = new Map<string, number>();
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
  let withImages = 0;
  let nextChapter: number | null = null;
  for (const chapter of chapters) {
    if ((counts.get(chapter.id) ?? 0) >= TARGET_IMAGES) {
      withImages++;
    } else if (nextChapter === null) {
      nextChapter = chapter.number;
    }
  }
  return {
    translated: chapters.length,
    withImages,
    pending: chapters.length - withImages,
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
          const image = await downloadHordeImage(result.imageUrl);
          const { ext, contentType } = hordeImageExtension(image);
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
    .eq("novel_id", novelId);
  return count ?? 0;
}

export async function GET(req: Request) {
  const novelId = new URL(req.url).searchParams.get("novelId");
  if (!novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const auth = await authorize(req, novelId);
  if ("error" in auth && auth.error) return auth.error;
  const progress = await computeProgress(auth.supabase!, novelId);
  const pendingJobs = await pendingJobCount(auth.supabase!, novelId);
  return NextResponse.json({ progress, pendingJobs });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    dryRun?: boolean;
    /** Refaz as imagens deste capítulo (apaga as atuais e gera de novo). */
    regenerateChapter?: number;
  };
  if (!body.novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const auth = await authorize(req, body.novelId);
  if ("error" in auth && auth.error) return auth.error;
  const { novel, supabase, user } = auth as {
    novel: { id: string; owner_id: string };
    supabase: Supabase;
    user: { id: string };
  };

  const hordeKey = await hordeKeyFor(supabase, user.id);

  // 1) Recolhe o que já ficou pronto na fila.
  let generated = 0;
  let waitEstimateSeconds = 0;
  if (!body.dryRun) {
    const collected = await collectFinishedJobs(supabase, novel, hordeKey);
    generated = collected.generated;
    waitEstimateSeconds = collected.waitEstimateSeconds;
  }

  // Capítulos traduzidos com texto suficiente para ilustrar.
  const { data: translated } = await supabase
    .from("chapters")
    .select("id, number, translated_text")
    .eq("novel_id", novel.id)
    .eq("is_translated", true)
    .order("number", { ascending: true })
    .limit(1000);
  const chapters = (translated ?? []).filter((c) => {
    const paragraphs = (c.translated_text ?? "")
      .split(/\n{2,}/)
      .filter((p: string) => p.trim());
    return paragraphs.length >= MIN_PARAGRAPHS;
  });

  // Imagens prontas + pedidos na fila por capítulo.
  const { data: allImages } = await supabase
    .from("chapter_images")
    .select("chapter_id, paragraph_index")
    .in("chapter_id", chapters.map((c) => c.id));
  const { data: allJobs } = await supabase
    .from("image_jobs")
    .select("chapter_id, paragraph_index")
    .eq("novel_id", novel.id);
  const coveredByChapter = new Map<string, Set<number>>();
  for (const row of [...(allImages ?? []), ...(allJobs ?? [])]) {
    const set = coveredByChapter.get(row.chapter_id) ?? new Set<number>();
    set.add(row.paragraph_index as number);
    coveredByChapter.set(row.chapter_id, set);
  }

  let target: (typeof chapters)[number] | null = null;
  if (body.regenerateChapter) {
    target = chapters.find((c) => c.number === body.regenerateChapter) ?? null;
    if (!target) {
      return NextResponse.json(
        { error: `Capítulo ${body.regenerateChapter} não encontrado entre os traduzidos.` },
        { status: 404 },
      );
    }
    if (!body.dryRun) {
      const { data: oldImages } = await supabase
        .from("chapter_images")
        .select("image_url")
        .eq("chapter_id", target.id);
      const paths = (oldImages ?? [])
        .map((i) => i.image_url as string)
        .filter((p) => !/^https?:\/\//.test(p));
      if (paths.length) await supabase.storage.from("chapter-images").remove(paths);
      await supabase.from("chapter_images").delete().eq("chapter_id", target.id);
      await supabase.from("image_jobs").delete().eq("chapter_id", target.id);
      coveredByChapter.set(target.id, new Set());
    }
  } else {
    target =
      chapters.find(
        (c) => (coveredByChapter.get(c.id)?.size ?? 0) < TARGET_IMAGES,
      ) ?? null;
  }

  const progressBefore = await computeProgress(supabase, novel.id);
  if (!target) {
    const pendingJobs = await pendingJobCount(supabase, novel.id);
    return NextResponse.json({
      done: pendingJobs === 0,
      generated,
      submitted: 0,
      pendingJobs,
      waitEstimateSeconds,
      progress: progressBefore,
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
  const candidates = [
    ...(credentials ?? []).filter((c) => c.user_id === user.id),
    ...(credentials ?? []).filter((c) => c.user_id !== user.id),
  ];
  if (candidates.length === 0) {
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
    .select("name, appearance")
    .eq("novel_id", novel.id);
  const knownCharacters: CharacterAppearance[] = (savedCharacters ?? []).map((c) => ({
    name: c.name as string,
    appearance: c.appearance as string,
  }));

  let scenes: { paragraphIndex: number; prompt: string; characters: string[] }[] = [];
  let foundCharacters: CharacterAppearance[] = [];
  let sceneError = "";
  for (const credential of candidates) {
    try {
      const apiKey = decryptSecret(credential.encrypted_key as string);
      const result = await nvidia.extractImportantScenes(
        apiKey,
        target.translated_text ?? "",
        knownCharacters,
        TARGET_IMAGES,
      );
      scenes = result.scenes;
      foundCharacters = result.characters;
      if (scenes.length > 0) break;
    } catch (err) {
      sceneError = err instanceof Error ? err.message : "falhou";
    }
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
  if (scenes.length === 0) {
    return NextResponse.json(
      {
        error: `Não consegui escolher as cenas do capítulo ${target.number} agora. Tente de novo em alguns minutos. (${sceneError.slice(0, 140)})`,
        generated,
        progress: progressBefore,
      },
      { status: 502 },
    );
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
    .slice(0, TARGET_IMAGES - covered.size);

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
    const seed = names[0] ? characterSeed(novel.id, names[0]) : undefined;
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
  if (submitted === 0 && generated === 0 && pendingJobs === 0 && submitError) {
    return NextResponse.json(
      {
        error: `O gerador anime não aceitou o pedido agora. Tente de novo em alguns minutos. (${submitError.slice(0, 140)})`,
        generated,
        submitted,
        pendingJobs,
        progress,
      },
      { status: 502 },
    );
  }
  return NextResponse.json({
    done: progress.pending === 0 && pendingJobs === 0,
    chapterNumber: target.number,
    generated,
    submitted,
    pendingJobs,
    waitEstimateSeconds,
    progress,
  });
}
