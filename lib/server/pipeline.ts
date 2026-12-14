import { decryptSecret } from "./crypto";
import * as nvidia from "./nvidia";
import * as gemini from "./gemini";
import { coverPrompt, scenePrompt } from "./translation-core";
import { isProvider, PROVIDER_LABEL, type Provider } from "../providers";

/** Mesmo esquema nos dois provedores: traduz + imagens no mesmo trabalho. */
const PROVIDER_CLIENTS = { nvidia, gemini } as const;
import { getServiceSupabase } from "../supabase/server";
import { RateLimitError } from "./translation-core";

/**
 * Pipeline único tradução + imagens (mesmo trabalho, mesma chave do
 * provedor escolhido no job: NVIDIA ou Gemini).
 * Regras invioláveis:
 * - a etapa de imagem NUNCA altera o texto;
 * - capítulo só é publicado com texto validado em pt-BR;
 * - imagens são salvas no capítulo e servem para todo mundo;
 * - falha de imagem não derruba a tradução, mas fica registrada.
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
  // Jobs antigos (antes do Gemini) não têm provider: são NVIDIA.
  const provider: Provider = isProvider(j.provider) ? j.provider : "nvidia";
  // Imagens: provedor separado (ex.: traduz Gemini + ilustra FLUX/NVIDIA).
  // Job antigo sem image_provider: FLUX/NVIDIA, como sempre foi.
  const imageProvider: Provider = isProvider(j.image_provider)
    ? j.image_provider
    : "nvidia";
  const client = PROVIDER_CLIENTS[provider];
  const imageClient = PROVIDER_CLIENTS[imageProvider];
  const label = PROVIDER_LABEL[provider];
  const imageLabel = PROVIDER_LABEL[imageProvider];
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
        supabase
          .from("api_credentials")
          .select("*")
          .eq("user_id", j.user_id)
          .in("provider", [provider, imageProvider]),
      ]);
    const credential = (credentialRows ?? []).find((c) => c.provider === provider);
    const imageCredential = (credentialRows ?? []).find(
      (c) => c.provider === imageProvider,
    );

    if (!chapter) throw new Error("Capítulo não encontrado.");
    if (!novel) throw new Error("Obra não encontrada.");
    if (!credential) {
      throw new Error(`Cadastre sua chave ${label} em Tradução para traduzir.`);
    }
    if (!credential.consent) {
      throw new Error(`É preciso consentir com o uso da sua chave ${label}.`);
    }
    if (credential.revoked_at) {
      throw new Error(`Sua chave ${label} foi revogada. Cadastre uma nova.`);
    }
    // Sem a chave do provedor de imagens, erro claro — sem trocar em silêncio.
    if (!imageCredential) {
      throw new Error(
        imageProvider === "nvidia"
          ? "Para ilustrar com o FLUX, cadastre sua chave NVIDIA em Tradução."
          : "Para ilustrar com o Gemini, cadastre sua chave Gemini em Tradução.",
      );
    }
    if (!imageCredential.consent) {
      throw new Error(
        `É preciso consentir com o uso da sua chave ${imageLabel} para as imagens.`,
      );
    }
    if (imageCredential.revoked_at) {
      throw new Error(
        `Sua chave ${imageLabel} (imagens) foi revogada. Cadastre uma nova.`,
      );
    }

    // Limite diário definido pelo próprio usuário (0/null = sem limite definido).
    if (credential.daily_limit && credential.daily_limit > 0) {
      const since = new Date();
      since.setHours(0, 0, 0, 0);
      const { count } = await supabase
        .from("contributions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", j.user_id)
        .eq("provider", provider)
        .gte("created_at", since.toISOString());
      if ((count ?? 0) >= credential.daily_limit) {
        await supabase
          .from("translation_jobs")
          .update({ status: "paused", error: "Limite diário da sua API atingido." })
          .eq("id", jobId);
        return;
      }
    }

    const apiKey = decryptSecret(credential.encrypted_key as string);
    const imageApiKey = decryptSecret(imageCredential.encrypted_key as string);

    const { data: glossaryRows } = await supabase
      .from("glossaries")
      .select("term, translation")
      .eq("novel_id", j.novel_id);
    const glossary = glossaryRows ?? [];

    // 1) Texto: traduz (ou repara trechos em outra língua) e valida pt-BR.
    let translatedText: string;
    if (chapter.is_translated && chapter.translated_text) {
      const repaired = await client.repairNonPortugueseParagraphs(
        apiKey,
        chapter.translated_text as string,
        glossary,
      );
      translatedText = repaired.text;
    } else {
      const original = (chapter.original_text as string | null) ?? "";
      if (!original.trim()) throw new Error("Capítulo sem texto original.");
      translatedText = await client.translateChapter(apiKey, original, glossary);
    }

    // 2) Imagens no mesmo trabalho, embutidas e salvas para todos.
    const warnings: string[] = [];
    const { data: existingImages } = await supabase
      .from("chapter_images")
      .select("id")
      .eq("chapter_id", j.chapter_id);
    if (!existingImages || existingImages.length === 0) {
      try {
        const scenes = await client.extractScenes(apiKey, translatedText);
        for (const scene of scenes) {
          try {
            const image = await imageClient.generateImage(imageApiKey, scenePrompt(scene.prompt));
            // Bucket privado: guarda o caminho; a leitura gera URL assinada.
            const url = await uploadImage(
              "chapter-images",
              `novels/${j.novel_id}/chapters/${j.chapter_id}/${scene.paragraphIndex}.jpg`,
              image.base64,
            );
            await supabase.from("chapter_images").insert({
              chapter_id: j.chapter_id,
              paragraph_index: scene.paragraphIndex,
              image_url: url,
              prompt: scene.prompt,
              model: image.model,
            });
          } catch (err) {
            warnings.push(
              `Imagem do parágrafo ${scene.paragraphIndex}: ${
                err instanceof Error ? err.message : "falhou"
              }`,
            );
          }
        }
      } catch (err) {
        warnings.push(
          `Análise de cenas: ${err instanceof Error ? err.message : "falhou"}`,
        );
      }
    }

    // 3) Publica o capítulo (texto intacto pela etapa de imagem).
    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("chapters")
      .update({
        translated_text: translatedText,
        is_translated: true,
        language_status: "published",
        translated_by: j.user_id,
        translated_with: provider,
        char_count: translatedText.length,
        published_at: chapter.published_at ?? now,
      })
      .eq("id", j.chapter_id);
    if (updateError) throw new Error(updateError.message);

    // Capa gerada com o nome da obra, se ainda não houver (falha não derruba).
    try {
      await generateCoverIfMissing(j.user_id, j.novel_id, imageProvider);
    } catch (err) {
      warnings.push(
        `Capa: ${err instanceof Error ? err.message : "falhou"}`,
      );
    }

    await supabase.from("contributions").insert({
      user_id: j.user_id,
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
      .update({
        status: "published",
        error: warnings.length ? warnings.join(" | ") : null,
      })
      .eq("id", jobId);

    await supabase.from("notifications").insert({
      user_id: j.user_id,
      type: "translation_completed",
      title: "Capítulo traduzido",
      body: warnings.length
        ? `"${novel.title}" capítulo ${chapter.number} traduzido. Algumas imagens falharam e serão tentadas de novo.`
        : `"${novel.title}" capítulo ${chapter.number} traduzido com imagens.`,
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
    .maybeSingle();
  if (!credential || credential.revoked_at || !credential.consent) return null;
  const apiKey = decryptSecret(credential.encrypted_key as string);
  const image = await PROVIDER_CLIENTS[provider].generateImage(
    apiKey,
    coverPrompt(novel.title as string, novel.synopsis as string | null),
  );
  const url = await uploadImage("covers", `${novel.owner_id}/${novelId}.jpg`, image.base64);
  await supabase.from("novels").update({ cover_url: url }).eq("id", novelId);
  return url;
}
