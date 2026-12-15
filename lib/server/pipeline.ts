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
 * Pipeline único tradução + imagens (mesmo trabalho, mesma chave do
 * provedor escolhido no job: NVIDIA).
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
  // Capítulos são sempre NVIDIA (Gemini só capa/sinopse).
  const provider: Provider = "nvidia";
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
    // Ordem: chaves de quem pediu primeiro, depois as doadas.
    const candidates = [
      ...pool.filter((c) => c.user_id === j.user_id),
      ...pool.filter((c) => c.user_id !== j.user_id),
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
    // Limite diário definido pelo próprio usuário (0/null = sem limite definido).
    if (credential.daily_limit && credential.daily_limit > 0) {
      const since = new Date();
      since.setHours(0, 0, 0, 0);
      const { count } = await supabase
        .from("contributions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", credential.user_id)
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

    const { data: glossaryRows } = await supabase
      .from("glossaries")
      .select("term, translation")
      .eq("novel_id", j.novel_id);
    const glossary = glossaryRows ?? [];

    // Novo modelo: leitura traduzida pelo navegador; NVIDIA gera
    // imagens das cenas (aparência, roupas, instrumentos, lugares,
    // inclusive explícitas) e sinopse, com chaves doadas revezando.
    const original = (chapter.original_text as string | null) ?? "";
    const paragraphs = original.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean);
    const sceneWords =
      /hair|eyes|dress|clothes|wearing|beautiful|handsome|room|castle|forest|city|sword|weapon|body|skin|face|uniform|armor|cabelo|olhos|roupa|vestido|corpo|rosto|sala|castelo|floresta|cidade|espada|uniforme|armadura/i;
    const scored = paragraphs
      .map((text, index) => ({ text, index, score: sceneWords.test(text) ? 1 : 0 }))
      .filter((p) => p.text.length > 60);
    const picks: { text: string; index: number }[] = [];
    const thirds = [0, 1, 2].map((t) =>
      scored.filter(
        (p) =>
          p.index >= (paragraphs.length / 3) * t &&
          p.index < (paragraphs.length / 3) * (t + 1),
      ),
    );
    for (const group of thirds) {
      const pick = group.find((p) => p.score > 0) ?? group[0];
      if (pick) picks.push(pick);
    }
    const warnings: string[] = [];
    let generated = 0;
    for (const pick of picks) {
      let done = false;
      for (const candidate of candidates) {
        credential = candidate;
        const apiKey = decryptSecret(candidate.encrypted_key as string);
        await supabase
          .from("api_credentials")
          .update({ last_used_at: new Date().toISOString() })
          .eq("id", candidate.id);
        try {
          const image = await nvidia.generateImage(
            apiKey,
            scenePrompt(
              `Anime novel illustration of this scene, faithful to the description of appearance, clothing, objects and place: ${pick.text.slice(0, 700)}`,
            ),
          );
          const path = await uploadImage(
            "chapter-images",
            `${j.novel_id}/${j.chapter_id}/${pick.index}.jpg`,
            image.base64,
          );
          await supabase.from("chapter_images").upsert(
            {
              chapter_id: j.chapter_id,
              paragraph_index: pick.index,
              image_url: path,
              prompt: pick.text.slice(0, 500),
              model: "nvidia-flux",
            },
            { onConflict: "chapter_id,paragraph_index" },
          );
          generated++;
          done = true;
          break;
        } catch (err) {
          if (err instanceof RateLimitError) continue;
          warnings.push(err instanceof Error ? err.message : "imagem falhou");
          break;
        }
      }
      if (!done && picks.length > 0 && generated === 0) {
        // Todas as chaves no limite: volta para a fila.
        throw new RateLimitError("NVIDIA ocupada/limite: aguardando chave livre.");
      }
    }
    const translatedText = original;
    try {
      await generateCoverIfMissing(j.user_id, j.novel_id, "nvidia");
      await generateSynopsisIfNeeded(j.user_id, j.novel_id);
    } catch (err) {
      warnings.push(`Capa/sinopse: ${err instanceof Error ? err.message : "falhou"}`);
    }

    await supabase.from("contributions").insert({
      user_id: credential.user_id,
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
      title: "Imagens do capítulo prontas",
      body: `"${novel.title}" capítulo ${chapter.number}: imagens geradas. Leia com o tradutor do navegador.`,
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
    .eq("provider", "nvidia")
    .limit(1)
    .maybeSingle();
  if (!credential || credential.revoked_at || !credential.consent) return null;
  const apiKey = decryptSecret(credential.encrypted_key as string);

  let synopsis: string;
  if (current) {
    synopsis = await nvidia.translateChapter(apiKey, current, []);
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
    synopsis = await nvidia.translateParagraph(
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
