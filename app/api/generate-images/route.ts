import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/server/crypto";
import * as nvidia from "@/lib/server/nvidia";
import {
  characterNameKey,
  characterSeed,
  importantScenePrompt,
  type CharacterAppearance,
} from "@/lib/server/translation-core";
import {
  generatePollinationsImage,
  PollinationsRateLimitError,
} from "@/lib/server/pollinations";

/**
 * IA de imagens das cenas (grátis): para cada capítulo traduzido,
 * escolhe as 2 cenas importantes (Nemotron com a chave NVIDIA já
 * salva, só para escolher cenas e escrever os prompts) e gera as
 * imagens no Pollinations, sem chave. Pedido de Matheus em
 * 17/12/2026. Cada chamada processa um capítulo (ou parte dele) e
 * devolve o progresso; o botão no site repete até zerar os
 * pendentes — fechar a página não perde nada, é só apertar de novo.
 */

export const maxDuration = 300;

const TARGET_IMAGES = 2;
const MIN_PARAGRAPHS = 8;
/** Orçamento de tempo por chamada (a geração gratuita espera ~45s). */
const TIME_BUDGET_MS = 240_000;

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

export async function GET(req: Request) {
  const novelId = new URL(req.url).searchParams.get("novelId");
  if (!novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const auth = await authorize(req, novelId);
  if ("error" in auth && auth.error) return auth.error;
  const progress = await computeProgress(auth.supabase!, novelId);
  return NextResponse.json({ progress });
}

export async function POST(req: Request) {
  const startedAt = Date.now();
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

  // Próximo capítulo traduzido com menos de 2 imagens.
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
  let target: (typeof chapters)[number] | null = null;
  let existingIndices: number[] = [];
  if (body.regenerateChapter) {
    // Refazer: apaga as imagens atuais do capítulo e gera de novo.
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
    }
    existingIndices = [];
  } else {
    for (const chapter of chapters) {
      const { data: images } = await supabase
        .from("chapter_images")
        .select("paragraph_index")
        .eq("chapter_id", chapter.id);
      const indices = (images ?? []).map((i) => i.paragraph_index as number);
      if (indices.length < TARGET_IMAGES) {
        target = chapter;
        existingIndices = indices;
        break;
      }
    }
  }
  const progressBefore = await computeProgress(supabase, novel.id);
  if (!target) {
    return NextResponse.json({ done: true, generated: 0, progress: progressBefore });
  }

  // Chave NVIDIA (só para escolher as cenas): a do usuário primeiro.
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
          "Para escolher as cenas importantes, o site usa sua chave NVIDIA já salva. Cadastre a sua em Tradução (menu ⋮) e tente de novo. As imagens em si são grátis e sem chave.",
      },
      { status: 400 },
    );
  }

  // Aparências já salvas da obra: a IA reutiliza as mesmas descrições
  // para não gerar personagens aleatórios.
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
  let nvidiaKey = "";
  for (const credential of candidates) {
    try {
      const apiKey = decryptSecret(credential.encrypted_key as string);
      nvidiaKey = apiKey;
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

  // Salva/atualiza as aparências (mantém a descrição mais completa).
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

  const needed = scenes
    .filter((s) => !existingIndices.includes(s.paragraphIndex))
    .slice(0, TARGET_IMAGES - existingIndices.length);

  // Prompt final: estilo anime na frente + cena com a aparência
  // salva dos personagens dentro da descrição. Seed fixa do
  // personagem principal ajuda a manter o visual.
  const buildPrompt = (scene: (typeof needed)[number]) => {
    const names =
      scene.characters.length > 0
        ? scene.characters
        : [...appearanceByKey.values()]
            .filter((c) => scene.prompt.toLowerCase().includes(c.name.toLowerCase()))
            .map((c) => c.name);
    const cast = names
      .map((name) => appearanceByKey.get(characterNameKey(name)))
      .filter((c): c is CharacterAppearance => Boolean(c));
    const mainCharacter = names[0];
    return {
      prompt: importantScenePrompt(scene.prompt, cast),
      seed: mainCharacter ? characterSeed(novel.id, mainCharacter) : undefined,
    };
  };

  const generateAndStore = async (scene: (typeof needed)[number]) => {
    const { prompt, seed } = buildPrompt(scene);
    // O gerador gratuito às vezes puxa para o realista: um juiz de
    // visão confere o estilo e, se sair realista, tenta de novo com
    // outra seed (máx. 2 tentativas por imagem).
    let image = await generatePollinationsImage(prompt, seed);
    if (nvidiaKey) {
      const verdict = await nvidia
        .judgeAnimeStyle(nvidiaKey, image)
        .catch(() => null);
      if (verdict === "realistic") {
        const elapsed = Date.now() - startedAt;
        if (elapsed + 60_000 <= TIME_BUDGET_MS) {
          await new Promise((r) => setTimeout(r, 46_000));
          const retry = await generatePollinationsImage(
            prompt,
            seed != null ? seed + 1 : undefined,
          ).catch(() => null);
          if (retry) image = retry;
        }
      }
    }
    const path = `${novel.owner_id}/${novel.id}/${target.id}/${scene.paragraphIndex}.jpg`;
    const { error: upError } = await supabase.storage
      .from("chapter-images")
      .upload(path, image, { contentType: "image/jpeg", upsert: true });
    if (upError) throw new Error(upError.message);
    await supabase.from("chapter_images").upsert(
      {
        chapter_id: target.id,
        paragraph_index: scene.paragraphIndex,
        image_url: path,
        prompt,
        model: "Pollinations FLUX (grátis)",
      },
      { onConflict: "chapter_id,paragraph_index" },
    );
  };

  let generated = 0;
  let waitingSeconds = 0;
  for (const scene of needed) {
    if (generated > 0 && Date.now() - startedAt > TIME_BUDGET_MS) break;
    try {
      await generateAndStore(scene);
      generated++;
    } catch (err) {
      if (err instanceof PollinationsRateLimitError) {
        const elapsed = Date.now() - startedAt;
        const waitMs = err.retryAfterSeconds * 1000;
        if (elapsed + waitMs + 15_000 <= TIME_BUDGET_MS) {
          await new Promise((r) => setTimeout(r, waitMs));
          try {
            await generateAndStore(scene);
            generated++;
            continue;
          } catch (retryErr) {
            if (retryErr instanceof PollinationsRateLimitError) {
              waitingSeconds = retryErr.retryAfterSeconds;
              break;
            }
            return NextResponse.json(
              {
                error: `A geração gratuita falhou no capítulo ${target.number}. Tente de novo em alguns minutos.`,
                generated,
                progress: await computeProgress(supabase, novel.id),
              },
              { status: 502 },
            );
          }
        }
        waitingSeconds = err.retryAfterSeconds;
        break;
      }
      return NextResponse.json(
        {
          error: `A geração gratuita falhou no capítulo ${target.number}. Tente de novo em alguns minutos. (${err instanceof Error ? err.message.slice(0, 140) : "erro"})`,
          generated,
          progress: await computeProgress(supabase, novel.id),
        },
        { status: 502 },
      );
    }
  }

  const progress = await computeProgress(supabase, novel.id);
  return NextResponse.json({
    done: progress.pending === 0,
    chapterNumber: target.number,
    generated,
    waitingSeconds,
    progress,
  });
}
