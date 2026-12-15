import {
  extractScenesWith,
  repairNonPortugueseParagraphsWith,
  translateChapterWith,
  translateParagraphWith,
  type ChatFn,
  type GeneratedImage,
  type ScenePrompt,
  RateLimitError,
} from "./translation-core";

export { coverPrompt, scenePrompt } from "./translation-core";
export type { GeneratedImage, ScenePrompt };

/**
 * Cliente Gemini (somente servidor), mesmo esquema da NVIDIA: a chave é
 * sempre a do usuário, descriptografada em memória no momento do uso —
 * nunca logada nem devolvida. Traduz E gera as imagens dos capítulos no
 * mesmo trabalho, com os mesmos prompts/validação pt-BR do núcleo
 * compartilhado (translation-core.ts).
 *
 * Texto: gemini-3.8-flash, fallback gemini-flash-latest e
 * gemini-2.5-flash quando o modelo não existe para a conta (404).
 * Imagem: gemini-3.1-flash-image, fallback gemini-2.5-flash-image.
 * Troca sem código: GEMINI_TRANSLATION_MODEL / GEMINI_IMAGE_MODEL.
 *
 * +18: o prompt pede tradução fiel; se o Gemini bloquear o conteúdo,
 * o erro é honesto no job — sem censura silenciosa e sem trocar de
 * provedor sem o usuário saber.
 */

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export const GEMINI_TRANSLATION_MODELS: string[] = [
  process.env.GEMINI_TRANSLATION_MODEL ?? "gemini-3.8-flash",
  "gemini-flash-latest",
  "gemini-2.5-flash",
].filter((m, i, arr) => arr.indexOf(m) === i);

/** Pista extra gratuita: Gemma 4 26B A4B na Gemini API (free tier). */
export const GEMMA_TRANSLATION_MODEL =
  process.env.GEMMA_TRANSLATION_MODEL ?? "gemma-4-26b-a4b-it";

export const GEMINI_IMAGE_MODELS: string[] = [
  process.env.GEMINI_IMAGE_MODEL ?? "gemini-3.1-flash-image",
  "gemini-2.5-flash-image",
].filter((m, i, arr) => arr.indexOf(m) === i);

interface GeminiPart {
  text?: string;
  /** Parte de "pensamento" do modelo: nunca entra na tradução. */
  thought?: boolean;
  inlineData?: { data?: string; mimeType?: string };
  inline_data?: { data?: string; mime_type?: string };
}

interface GeminiResponse {
  candidates?: {
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

/** Traduz o erro HTTP do Gemini para pt-BR claro, sem expor a chave. */
function geminiError(status: number, detail: string, context: string): Error {
  const lower = detail.toLowerCase();
  if (status === 400 && (lower.includes("api key") || lower.includes("api_key"))) {
    return new Error(
      `Chave do Gemini inválida (${context}). Confira a chave cadastrada em Tradução.`,
    );
  }
  if (status === 401 || status === 403) {
    return new Error(
      `O Gemini recusou a chave (${context}, HTTP ${status}). ` +
        "Confira se a chave está ativa e com a API do Gemini liberada.",
    );
  }
  if (status === 429 || lower.includes("quota") || lower.includes("rate limit")) {
    return new RateLimitError(
      `Limite/cota do Gemini atingido (${context}). ` +
        "O restante fica na fila para continuar depois.",
    );
  }
  if (status === 404) {
    return new Error(`Modelo do Gemini indisponível para esta conta (${context}).`);
  }
  return new Error(`Gemini ${context} HTTP ${status}: ${detail.slice(0, 300)}`);
}

async function generateContent(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
): Promise<{ status: number; json: GeminiResponse; raw: string }> {
  const res = await fetch(`${API_BASE}/${model}:generateContent`, {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: {
      "x-goog-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text().catch(() => "");
  let json: GeminiResponse = {};
  try {
    json = JSON.parse(raw) as GeminiResponse;
  } catch {
    // corpo não-JSON: tratado pelo chamador via status/raw
  }
  return { status: res.status, json, raw };
}

function chatFn(apiKey: string, models: string[] = GEMINI_TRANSLATION_MODELS): ChatFn {
  return async (messages, opts = {}) => {
    const system = messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");
    const userText = messages
      .filter((m) => m.role !== "system")
      .map((m) => m.content)
      .join("\n\n");
    const generationConfig: Record<string, unknown> = {
      temperature: opts.temperature ?? 0.3,
      maxOutputTokens: opts.maxTokens ?? 8192,
    };
    // Gemma 4 pensa antes de responder por padrão; para traduzir,
    // pensar só atrasa e consome o limite de saída. "minimal" desliga
    // o pensamento (documentação da Gemini API para o Gemma 4).
    if (models.includes(GEMMA_TRANSLATION_MODEL)) {
      generationConfig.thinkingConfig = { thinkingLevel: "minimal" };
    }
    const body: Record<string, unknown> = {
      contents: [{ role: "user", parts: [{ text: userText }] }],
      generationConfig,
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    const errors: string[] = [];
    for (const model of models) {
      let result: { status: number; json: GeminiResponse; raw: string };
      try {
        result = await generateContent(apiKey, model, body);
      } catch (err) {
        errors.push(`${model}: ${err instanceof Error ? err.message : "erro de rede"}`);
        continue;
      }
      const { status, json, raw } = result;
      if (status >= 200 && status < 300) {
        const blockReason = json.promptFeedback?.blockReason;
        const candidate = json.candidates?.[0];
        if (blockReason || candidate?.finishReason === "SAFETY") {
          throw new Error(
            "O Gemini bloqueou este conteúdo pelas regras do provedor. " +
              "Nada foi censurado nem trocado de provedor: tente com a NVIDIA " +
              "se quiser traduzir este capítulo.",
          );
        }
        const text = (candidate?.content?.parts ?? [])
          .filter((p) => !p.thought)
          .map((p) => p.text ?? "")
          .join("")
          .trim();
        if (!text) {
          throw new Error("O Gemini respondeu sem texto de tradução.");
        }
        return text;
      }
      // Se a API rejeitar a thinkingConfig neste modelo, tenta de novo
      // sem ela em vez de matar a pista Gemma inteira.
      if (
        status === 400 &&
        generationConfig.thinkingConfig &&
        /thinking/i.test(json.error?.message ?? raw)
      ) {
        delete generationConfig.thinkingConfig;
        try {
          const retry = await generateContent(apiKey, model, body);
          if (retry.status >= 200 && retry.status < 300) {
            const text = (retry.json.candidates?.[0]?.content?.parts ?? [])
              .filter((p) => !p.thought)
              .map((p) => p.text ?? "")
              .join("")
              .trim();
            if (text) return text;
          }
          errors.push(`${model}: HTTP ${retry.status} (sem thinkingConfig)`);
          continue;
        } catch (err) {
          errors.push(`${model}: ${err instanceof Error ? err.message : "erro de rede"}`);
          continue;
        }
      }
      // 404 = modelo não existe para a conta: tenta o próximo da lista.
      if (status === 404) {
        errors.push(`${model}: HTTP 404`);
        continue;
      }
      throw geminiError(status, json.error?.message ?? raw, "tradução");
    }
    throw new Error(
      `Nenhum modelo de texto do Gemini respondeu (${errors.join(" | ")}). ` +
        "Confira a chave ou defina GEMINI_TRANSLATION_MODEL no servidor.",
    );
  };
}

export function translateParagraph(
  apiKey: string,
  paragraph: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  return translateParagraphWith(chatFn(apiKey), paragraph, glossary);
}

/** Traduz com o Gemma 4 26B A4B (pista extra gratuita da Gemini API). */
export function translateChapterGemma(
  apiKey: string,
  originalText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  return translateChapterWith(
    chatFn(apiKey, [GEMMA_TRANSLATION_MODEL]),
    originalText,
    glossary,
  );
}

export function translateChapter(
  apiKey: string,
  originalText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  return translateChapterWith(chatFn(apiKey), originalText, glossary);
}

export function repairNonPortugueseParagraphs(
  apiKey: string,
  currentText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<{ text: string; repaired: number }> {
  return repairNonPortugueseParagraphsWith(chatFn(apiKey), currentText, glossary);
}

export function extractScenes(
  apiKey: string,
  translatedText: string,
  maxScenes = 3,
): Promise<ScenePrompt[]> {
  return extractScenesWith(chatFn(apiKey), translatedText, maxScenes);
}

/**
 * Gera imagem com a chave Gemini do usuário (mesmo esquema da NVIDIA:
 * Semi-Realistic Digital Anime Art via prompt, embutida e salva para
 * todos). Fallback de modelo em 404; erro final lista o motivo de cada
 * modelo — nada de falhar em silêncio.
 */
export async function generateImage(
  apiKey: string,
  prompt: string,
): Promise<GeneratedImage> {
  const errors: string[] = [];
  for (const model of GEMINI_IMAGE_MODELS) {
    let result: { status: number; json: GeminiResponse; raw: string };
    try {
      result = await generateContent(apiKey, model, {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"] },
      });
    } catch (err) {
      errors.push(`${model}: ${err instanceof Error ? err.message : "erro de rede"}`);
      continue;
    }
    const { status, json, raw } = result;
    if (status >= 200 && status < 300) {
      const blockReason = json.promptFeedback?.blockReason;
      const candidate = json.candidates?.[0];
      if (blockReason || candidate?.finishReason === "SAFETY") {
        errors.push(`${model}: imagem bloqueada pelas regras do Gemini`);
        continue;
      }
      const part = (candidate?.content?.parts ?? []).find(
        (p) => p.inlineData?.data || p.inline_data?.data,
      );
      const base64 = part?.inlineData?.data ?? part?.inline_data?.data;
      if (base64) return { base64, model };
      errors.push(`${model}: resposta sem imagem`);
      continue;
    }
    if (status === 404) {
      errors.push(`${model}: HTTP 404`);
      continue;
    }
    // Chave inválida/cota: não adianta tentar o outro modelo.
    throw geminiError(status, json.error?.message ?? raw, "imagem");
  }
  throw new Error(`Nenhum modelo de imagem do Gemini respondeu. ${errors.join(" | ")}`);
}
