import { decryptSecret } from "./crypto";
import * as nvidia from "./nvidia";
import { generateFreeImage } from "./freeimage";
import * as gemini from "./gemini";
import { coverPrompt, scenePrompt } from "./translation-core";
import { isProvider, PROVIDER_LABEL, type Provider } from "../providers";

/** Mesmo esquema nos dois provedores: traduz + imagens no mesmo trabalho. */
const PROVIDER_CLIENTS = { nvidia, gemini } as const;
import { getServiceSupabase } from "../supabase/server";
import { RateLimitError } from "./translation-core";
import { rotateLanes } from "./lanes";
import { isPortugueseParagraph } from "../language";

/**
 * Pipeline de tradução de capítulos (NVIDIA/Nemotron).
 * Regras invioláveis:
 * - capítulo só é publicado com texto validado em pt-BR;
 * - recusa/resumo do modelo nunca é publicado (translation-core);
 * - o texto original fica guardado; a tradução salva serve para todo mundo;
 * - limite da NVIDIA (429/502) volta o capítulo para a fila e reveza a chave;
 * - depois de traduzir, gera até 2 imagens das cenas do capítulo
 *   (aparência/roupa/cenário) e salva para todo mundo; falha de imagem
 *   NÃO derruba a tradução — fica registrada e dá para ilustrar depois.
 */

interface JobRow {
  id: string;
  user_id: string;
  novel_id: string;
  chapter_id: string;
  status: string;
  attempts: number;
  provider?: string | null;
  image_provider?: string | null;
  /** Refaz capítulo já traduzido (ex.: tradução contaminada). */
  retranslate?: boolean | null;
}

async function uploadImage(
  bucket: string,
  path: string,
  base64: string,
): Promise<string> {
  const supabase = getServiceSupabase();
  const bytes = Buffer.from(base64, "base64");
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, bytes, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Upload de imagem falhou: ${error.message}`);
  if (bucket === "covers") {
    const { data } = supabase.storage.from(bucket).getPublicUrl(path);
    return data.publicUrl;
  }
  return path;
}

export async function processTranslationJob(jobId: string): Promise<void> {
  const supabase = getServiceSupabase();

  const { data: job, error: jobError } = await supabase
    .from("translation_jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();
  if (jobError || !job) throw new Error(`Job ${jobId} não encontrado.`);
  const j = job as JobRow;
  // Capítulos são sempre traduzidos com NVIDIA (Ultra, com reserva
  // rápida Lightning). Depois de traduzir, o capítulo ganha imagens
  // das cenas (FLUX/NVIDIA), salvas para todo mundo.
  const provider: Provider = "nvidia";
  // image_provider fica só por compatibilidade com jobs antigos e
  // para o registro de contribuição; as imagens são sempre NVIDIA.
  const imageProvider: Provider = isProvider(j.image_provider)
    ? j.image_provider
    : "nvidia";
  const label = PROVIDER_LABEL[provider];
  if (j.status === "completed" || j.status === "published") return;

  await supabase
    .from("translation_jobs")
    .update({ status: "processing", attempts: (j.attempts ?? 0) + 1 })
    .eq("id", jobId);

  // Heartbeat: capítulo longo (limites de API) não pode parecer morto
  // e ser reivindicado por outra máquina no meio — isso duplicava o
  // trabalho e travava a fila. Atualiza updated_at a cada 4 minutos.
  const heartbeat = setInterval(() => {
    void supabase
      .from("translation_jobs")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", jobId)
      .eq("status", "processing");
  }, 4 * 60_000);

  try {
    const [
      { data: chapter },
      { data: novel },
      { data: credentialRows },
      { data: geminiRows },
    ] = await Promise.all([
      supabase.from("chapters").select("*").eq("id", j.chapter_id).maybeSingle(),
      supabase.from("novels").select("*").eq("id", j.novel_id).maybeSingle(),
      // Pool de doação: todas as chaves NVIDIA consentidas e ativas.
      // A de quem pediu vem primeiro; depois a menos usada recentemente.
      supabase
        .from("api_credentials")
        .select("*")
        .eq("provider", "nvidia")
        .eq("consent", true)
        .is("revoked_at", null)
        .order("last_used_at", { ascending: true, nullsFirst: true }),
      // Pista extra gratuita: Gemma 4 26B A4B via Gemini API, com as
      // chaves Gemini consentidas (de quem pediu primeiro, depois doadas).
      supabase
        .from("api_credentials")
        .select("*")
        .eq("provider", "gemini")
        .eq("consent", true)
        .is("revoked_at", null)
        .order("last_used_at", { ascending: true, nullsFirst: true }),
    ]);
    const pool = credentialRows ?? [];
    // Ordem: chaves de quem pediu primeiro, depois as doadas (donate).
    const candidates = [
      ...pool.filter((c) => c.user_id === j.user_id),
      ...pool.filter((c) => c.user_id !== j.user_id && c.donate !== false),
    ];
    const geminiPool = geminiRows ?? [];
    const geminiCandidates = [
      ...geminiPool.filter((c) => c.user_id === j.user_id),
      ...geminiPool.filter((c) => c.user_id !== j.user_id && c.donate !== false),
    ];
    // Pistas intercaladas: NVIDIA, Gemma, NVIDIA, Gemma… O ponto de
    // partida gira por capítulo (rotateLanes): metade dos capítulos
    // começa pela NVIDIA e metade pelo Gemma, para as duas cotas
    // gratuitas trabalharem em paralelo em vez de o Gemma só entrar
    // depois de a NVIDIA esgotar as esperas do 429. Se a primeira
    // pista falhar, as demais seguem como reserva na ordem circular.
    type Lane = { kind: "nvidia" | "gemma"; cred: (typeof candidates)[number] };
    const interleaved: Lane[] = [];
    for (let i = 0; i < Math.max(candidates.length, geminiCandidates.length); i++) {
      if (candidates[i]) interleaved.push({ kind: "nvidia", cred: candidates[i] });
      if (geminiCandidates[i]) interleaved.push({ kind: "gemma", cred: geminiCandidates[i] });
    }
    const lanes = rotateLanes(interleaved, j.chapter_id);
    let credential = lanes[0]?.cred;
    const imageCredential = (credentialRows ?? []).find(
      (c) => c.provider === imageProvider,
    );

    if (!chapter) throw new Error("Capítulo não encontrado.");
    if (!novel) throw new Error("Obra não encontrada.");
    if (!credential) {
      throw new Error(
        "Nenhuma chave disponível: cadastre sua chave NVIDIA ou Gemini (Gemma 4 grátis) em Tradução, ou aguarde um doador.",
      );
    }
    if (!credential.consent) {
      throw new Error(`É preciso consentir com o uso da sua chave ${label}.`);
    }
    if (credential.revoked_at) {
      throw new Error(`Sua chave ${label} foi revogada. Cadastre uma nova.`);
    }
    const { data: glossaryRows } = await supabase
      .from("glossaries")
      .select("term, translation")
      .eq("novel_id", j.novel_id);
    const glossary = glossaryRows ?? [];

    // Capítulo já traduzido: só ilustra se ainda não tiver imagens
    // (job de ilustração) — exceto em retradução explícita, que refaz
    // do original e só troca o texto publicado quando a nova tradução
    // valida (e aí as imagens são refeitas para o texto novo).
    if (!j.retranslate && chapter.is_translated && chapter.translated_text) {
      const warnings = await generateChapterImages(
        candidates,
        novel,
        chapter,
        chapter.translated_text as string,
      );
      await supabase
        .from("translation_jobs")
        .update({
          status: "published",
          error: warnings.length ? warnings.join(" | ") : null,
        })
        .eq("id", jobId);
      return;
    }

    const originalText = ((chapter.original_text as string | null) ?? "").trim();
    if (!originalText) {
      throw new Error(
        "Capítulo sem texto para traduzir (capítulos de páginas em imagem não são traduzidos).",
      );
    }

    // Traduz reveando pistas: NVIDIA (Ultra, com reserva Lightning) e
    // Gemma 4 grátis intercalados. Qualquer falha numa pista (limite,
    // chave, modelo) passa para a próxima em vez de falhar o capítulo;
    // a validação pt-BR e a trava anti-contaminação valem para todas.
    let translatedText = "";
    let translationModel = nvidia.TRANSLATION_MODEL;
    let usedCredential: (typeof candidates)[number] | null = null;
    let usedProvider: Provider = "nvidia";
    let lastError: unknown = null;
    for (const lane of lanes) {
      const candidate = lane.cred;
      const laneProvider: Provider = lane.kind === "gemma" ? "gemini" : "nvidia";
      if (candidate.daily_limit && candidate.daily_limit > 0) {
        const since = new Date();
        since.setHours(0, 0, 0, 0);
        const { count } = await supabase
          .from("contributions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", candidate.user_id)
          .eq("provider", laneProvider)
          .gte("created_at", since.toISOString());
        if ((count ?? 0) >= candidate.daily_limit) continue;
      }
      try {
        const apiKey = decryptSecret(candidate.encrypted_key as string);
        if (lane.kind === "gemma") {
          translatedText = await gemini.translateChapterGemma(
            apiKey,
            originalText,
            glossary,
          );
          translationModel = `Gemma 4 26B A4B (Gemini API)`;
        } else {
          const result = await nvidia.translateChapterDetailed(
            apiKey,
            originalText,
            glossary,
          );
          translatedText = result.text;
          translationModel = result.usedFallback
            ? `${result.model} (reserva rápida)`
            : result.model;
        }
        usedCredential = candidate;
        usedProvider = laneProvider;
        break;
      } catch (err) {
        lastError = err;
        console.log(
          `[pipeline] pista ${lane.kind} falhou (${err instanceof Error ? err.message.slice(0, 140) : "erro"}); tentando a próxima.`,
        );
        continue;
      }
    }
    if (!usedCredential) {
      throw (
        lastError ??
        new RateLimitError(
          "Nenhuma chave disponível agora (limite diário ou limite dos provedores). O capítulo volta para a fila.",
        )
      );
    }

    // Publica a tradução salva: o leitor passa a servir o texto em pt-BR.
    const { error: chapterError } = await supabase
      .from("chapters")
      .update({
        translated_text: translatedText,
        is_translated: true,
        language_status: "published",
        translated_by: usedCredential.user_id,
        translated_with:
          usedProvider === "gemini" ? translationModel : `NVIDIA ${translationModel}`,
        published_at: chapter.published_at ?? new Date().toISOString(),
      })
      .eq("id", j.chapter_id);
    if (chapterError) {
      throw new Error(`Falha ao publicar a tradução: ${chapterError.message}`);
    }
    await supabase
      .from("api_credentials")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", usedCredential.id);

    // Imagens das cenas, no mesmo trabalho. Na retradução, as imagens
    // antigas saem primeiro (os parágrafos podem ter mudado de lugar).
    // Falha de imagem não derruba a tradução: vira aviso no job.
    if (j.retranslate) {
      await supabase.from("chapter_images").delete().eq("chapter_id", j.chapter_id);
    }
    // Imagens são sempre NVIDIA (FLUX): só chaves NVIDIA entram aqui,
    // com a que traduziu na frente quando foi uma delas.
    const imageWarnings = await generateChapterImages(
      [
        ...candidates.filter((c) => c.id === usedCredential.id),
        ...candidates.filter((c) => c.id !== usedCredential.id),
      ],
      novel,
      chapter,
      translatedText,
    );

    // Retradução não conta capítulo de novo no ranking: é o mesmo
    // capítulo sendo refeito, não um capítulo novo ajudado.
    if (!j.retranslate) {
      await supabase.from("contributions").insert({
        user_id: usedCredential.user_id,
        kind: "translation",
        chapters_count: 1,
        chars_count: translatedText.length,
        novel_id: j.novel_id,
        chapter_id: j.chapter_id,
        provider: usedProvider,
        image_provider: imageProvider,
      });
    }

    await supabase
      .from("translation_jobs")
      .update({
        status: "published",
        error: imageWarnings.length ? imageWarnings.join(" | ") : null,
      })
      .eq("id", jobId);

    await supabase.from("notifications").insert({
      user_id: j.user_id,
      type: "translation_completed",
      title: j.retranslate ? "Capítulo retraduzido" : "Capítulo traduzido",
      body: j.retranslate
        ? `"${novel.title}" — capítulo ${chapter.number} retraduzido e atualizado.`
        : `"${novel.title}" — capítulo ${chapter.number} traduzido para português.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro desconhecido.";
    // Limite do provedor não é erro do capítulo: volta para a fila.
    const status = err instanceof RateLimitError ? "queued" : "failed";
    await supabase
      .from("translation_jobs")
      .update({ status, error: message })
      .eq("id", jobId);
    throw err;
  } finally {
    clearInterval(heartbeat);
  }
}

/**
 * Gera até 2 imagens das cenas do capítulo traduzido (aparência, roupa,
 * cenário) e salva no capítulo para todo mundo. Capítulo que já tem
 * imagens é pulado. Devolve avisos (não lança): imagem nunca derruba
 * a tradução.
 */
async function generateChapterImages(
  candidates: { id: string; encrypted_key: unknown }[],
  novel: { id: string; owner_id: string },
  chapter: { id: string },
  translatedText: string,
): Promise<string[]> {
  const warnings: string[] = [];
  const supabase = getServiceSupabase();
  const { data: existing } = await supabase
    .from("chapter_images")
    .select("id, image_url")
    .eq("chapter_id", chapter.id);
  // Imagem preta (filtro do FLUX devolve um JPEG preto de ~6 KB) não
  // conta como ilustração: apaga e gera de novo.
  let hasValidImage = false;
  for (const row of existing ?? []) {
    let valid = /^https?:\/\//.test(row.image_url as string);
    if (!valid) {
      const { data: file } = await supabase.storage
        .from("chapter-images")
        .download(row.image_url as string);
      valid = Boolean(file && file.size >= 20_000);
    }
    if (valid) {
      hasValidImage = true;
    } else {
      await supabase.from("chapter_images").delete().eq("id", row.id);
      await supabase.storage
        .from("chapter-images")
        .remove([row.image_url as string])
        .catch(() => undefined);
    }
  }
  if (hasValidImage) return warnings;

  for (const candidate of candidates) {
    try {
      const apiKey = decryptSecret(candidate.encrypted_key as string);
      const scenes = await nvidia.extractScenes(apiKey, translatedText, 2);
      if (scenes.length === 0) return warnings;
      let generated = 0;
      for (const scene of scenes) {
        try {
          let image: Awaited<ReturnType<typeof nvidia.generateImage>>;
          try {
            image = await nvidia.generateImage(apiKey, scenePrompt(scene.prompt));
          } catch (err) {
            // Filtro de conteúdo: tenta de novo com a cena suavizada
            // (roupa modesta) em vez de deixar o capítulo sem imagem.
            if (!/preta|filtro/i.test(err instanceof Error ? err.message : "")) {
              throw err;
            }
            const softened =
              scene.prompt.replace(
                /\b(lingerie|underwear|bikini|swimsuit|nude|naked|sexy|seductive|revealing|cleavage)\b/gi,
                "elegant outfit",
              ) + ", fully clothed, modest outfit, safe for work, wholesome";
            try {
              image = await nvidia.generateImage(apiKey, scenePrompt(softened));
            } catch {
              // FLUX segue devolvendo preto: gerador gratuito garante
              // a ilustração colorida da cena suavizada.
              image = await generateFreeImage(scenePrompt(softened));
            }
          }
          const path = await uploadImage(
            "chapter-images",
            `${novel.owner_id}/${novel.id}/${chapter.id}/${scene.paragraphIndex}.jpg`,
            image.base64,
          );
          const { error } = await supabase.from("chapter_images").upsert(
            {
              chapter_id: chapter.id,
              paragraph_index: scene.paragraphIndex,
              image_url: path,
              prompt: scene.prompt,
              model: image.model,
            },
            { onConflict: "chapter_id,paragraph_index" },
          );
          if (error) throw new Error(error.message);
          generated++;
        } catch (err) {
          warnings.push(
            `Imagem do parágrafo ${scene.paragraphIndex}: ${
              err instanceof Error ? err.message.slice(0, 160) : "falhou"
            }`,
          );
        }
      }
      if (generated > 0) return warnings;
      // Nenhuma imagem saiu com esta chave: tenta a próxima do pool.
    } catch (err) {
      warnings.push(
        `Imagens: ${err instanceof Error ? err.message.slice(0, 160) : "falhou"}`,
      );
    }
  }
  return warnings;
}

/** Gera capa (com o nome da obra) quando a obra ainda não tem. */
export async function generateCoverIfMissing(
  userId: string,
  novelId: string,
  provider: Provider = "nvidia",
): Promise<string | null> {
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("*")
    .eq("id", novelId)
    .maybeSingle();
  if (!novel || novel.cover_url) return novel?.cover_url ?? null;
  const { data: credential } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("user_id", userId)
    .eq("provider", provider)
    .eq("consent", true)
    .is("revoked_at", null)
    .order("last_used_at", { ascending: true, nullsFirst: true })
    .limit(1)
    .maybeSingle();
  if (!credential) return null;
  const apiKey = decryptSecret(credential.encrypted_key as string);
  const image = await PROVIDER_CLIENTS[provider].generateImage(
    apiKey,
    coverPrompt(novel.title as string, novel.synopsis as string | null),
  );
  const url = await uploadImage("covers", `${novel.owner_id}/${novelId}.jpg`, image.base64);
  await supabase.from("novels").update({ cover_url: url }).eq("id", novelId);
  return url;
}

/**
 * Sinopse automática só com Gemini, só se precisar: se estiver vazia,
 * gera a partir do começo da obra; se estiver em outra língua, traduz.
 * Sinopse já em português não é tocada.
 */
export async function generateSynopsisIfNeeded(
  userId: string,
  novelId: string,
): Promise<string | null> {
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("*")
    .eq("id", novelId)
    .maybeSingle();
  if (!novel) return null;
  const current = ((novel.synopsis as string | null) ?? "").trim();
  if (current && isPortugueseParagraph(current)) return current;

  const { data: credential } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("user_id", userId)
    .eq("provider", "gemini")
    .maybeSingle();
  if (!credential || credential.revoked_at || !credential.consent) return null;
  const apiKey = decryptSecret(credential.encrypted_key as string);

  let synopsis: string;
  if (current) {
    synopsis = await gemini.translateChapter(apiKey, current, []);
  } else {
    const { data: chapters } = await supabase
      .from("chapters")
      .select("translated_text, original_text")
      .eq("novel_id", novelId)
      .order("number", { ascending: true })
      .limit(3);
    const sample = (chapters ?? [])
      .map((c) => (c.translated_text as string) || (c.original_text as string) || "")
      .join("\n\n")
      .slice(0, 6000);
    if (!sample.trim()) return null;
    synopsis = await gemini.translateParagraph(
      apiKey,
      `Escreva uma sinopse curta e chamativa em português brasileiro para a novel "${novel.title}", baseada neste começo:\n\n${sample}`,
      [],
    );
  }
  synopsis = synopsis.trim();
  if (!synopsis) return null;
  await supabase.from("novels").update({ synopsis }).eq("id", novelId);
  return synopsis;
}
