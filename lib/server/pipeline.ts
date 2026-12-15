import { decryptSecret } from "./crypto";
import * as nvidia from "./nvidia";
import * as gemini from "./gemini";
import { coverPrompt, scenePrompt } from "./translation-core";
import { isProvider, PROVIDER_LABEL, type Provider } from "../providers";

/** Mesmo esquema nos dois provedores: traduz + imagens no mesmo trabalho. */
const PROVIDER_CLIENTS = { nvidia, gemini } as const;
import { getServiceSupabase } from "../supabase/server";
import { RateLimitError } from "./translation-core";
import { isPortugueseParagraph } from "../language";

/**
 * Pipeline de tradução de capítulos (NVIDIA/Nemotron).
 * Regras invioláveis:
 * - capítulo só é publicado com texto validado em pt-BR;
 * - recusa/resumo do modelo nunca é publicado (translation-core);
 * - o texto original fica guardado; a tradução salva serve para todo mundo;
 * - limite da NVIDIA (429/502) volta o capítulo para a fila e reveza a chave;
 * - imagens dentro dos capítulos NÃO são geradas (decisão do dono).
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
  // rápida Lightning). O Gemini só ajuda na sinopse automática, e a
  // capa é só NVIDIA — sem imagens dentro dos capítulos.
  const provider: Provider = "nvidia";
  // image_provider fica só por compatibilidade com jobs antigos e
  // para o registro de contribuição; nenhuma imagem é gerada aqui.
  const imageProvider: Provider = isProvider(j.image_provider)
    ? j.image_provider
    : "nvidia";
  const label = PROVIDER_LABEL[provider];
  if (j.status === "completed" || j.status === "published") return;

  await supabase
    .from("translation_jobs")
    .update({ status: "processing", attempts: (j.attempts ?? 0) + 1 })
    .eq("id", jobId);

  try {
    const [{ data: chapter }, { data: novel }, { data: credentialRows }] =
      await Promise.all([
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
      ]);
    const pool = credentialRows ?? [];
    // Ordem: chaves de quem pediu primeiro, depois as doadas (donate).
    const candidates = [
      ...pool.filter((c) => c.user_id === j.user_id),
      ...pool.filter((c) => c.user_id !== j.user_id && c.donate !== false),
    ];
    let credential = candidates[0];
    const imageCredential = (credentialRows ?? []).find(
      (c) => c.provider === imageProvider,
    );

    if (!chapter) throw new Error("Capítulo não encontrado.");
    if (!novel) throw new Error("Obra não encontrada.");
    if (!credential) {
      throw new Error(
        `Nenhuma chave ${label} disponível: cadastre a sua em Tradução ou aguarde um doador.`,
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

    // Capítulo já traduzido: nada a fazer (repetir o job não duplica nada).
    if (chapter.is_translated && chapter.translated_text) {
      await supabase
        .from("translation_jobs")
        .update({ status: "published", error: null })
        .eq("id", jobId);
      return;
    }

    const originalText = ((chapter.original_text as string | null) ?? "").trim();
    if (!originalText) {
      throw new Error(
        "Capítulo sem texto para traduzir (capítulos de páginas em imagem não são traduzidos).",
      );
    }

    // Traduz com a chave de quem pediu; se a NVIDIA limitar (429/502),
    // reveza para a próxima chave do pool em vez de falhar o capítulo.
    // Dentro de cada chave, o modelo principal (Ultra) tem reserva
    // rápida (Lightning) automática — ver translateChapterDetailed.
    let translatedText = "";
    let translationModel = nvidia.TRANSLATION_MODEL;
    let usedCredential: (typeof candidates)[number] | null = null;
    let lastError: unknown = null;
    for (const candidate of candidates) {
      if (candidate.daily_limit && candidate.daily_limit > 0) {
        const since = new Date();
        since.setHours(0, 0, 0, 0);
        const { count } = await supabase
          .from("contributions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", candidate.user_id)
          .eq("provider", provider)
          .gte("created_at", since.toISOString());
        if ((count ?? 0) >= candidate.daily_limit) continue;
      }
      try {
        const apiKey = decryptSecret(candidate.encrypted_key as string);
        const result = await nvidia.translateChapterDetailed(
          apiKey,
          originalText,
          glossary,
        );
        translatedText = result.text;
        translationModel = result.usedFallback
          ? `${result.model} (reserva rápida)`
          : result.model;
        usedCredential = candidate;
        break;
      } catch (err) {
        lastError = err;
        if (err instanceof RateLimitError) continue;
        throw err;
      }
    }
    if (!usedCredential) {
      throw (
        lastError ??
        new RateLimitError(
          "Nenhuma chave NVIDIA disponível agora (limite diário ou limite da NVIDIA). O capítulo volta para a fila.",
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
        translated_with: `NVIDIA ${translationModel}`,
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

    await supabase.from("contributions").insert({
      user_id: usedCredential.user_id,
      kind: "translation",
      chapters_count: 1,
      chars_count: translatedText.length,
      novel_id: j.novel_id,
      chapter_id: j.chapter_id,
      provider,
      image_provider: imageProvider,
    });

    await supabase
      .from("translation_jobs")
      .update({ status: "published", error: null })
      .eq("id", jobId);

    await supabase.from("notifications").insert({
      user_id: j.user_id,
      type: "translation_completed",
      title: "Capítulo traduzido",
      body: `"${novel.title}" — capítulo ${chapter.number} traduzido para português.`,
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
  }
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
