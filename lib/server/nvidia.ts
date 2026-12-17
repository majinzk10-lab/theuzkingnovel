import {
  extractImportantScenesWith,
  extractScenesWith,
  repairNonPortugueseParagraphsWith,
  translateChapterWith,
  translateParagraphWith,
  type ChatFn,
  type GeneratedImage,
  type ScenePrompt,
  RateLimitError,
  sleep,
} from "./translation-core";

export { coverPrompt, scenePrompt } from "./translation-core";
export type { GeneratedImage, ScenePrompt };

/**
 * Cliente NVIDIA (somente servidor). A chave é sempre a do usuário,
 * descriptografada em memória no momento do uso — nunca logada.
 *
 * Tradução: Nemotron 3 Ultra como modelo principal (qualidade), com
 * reserva automática no Nemotron 3.5 Lightning (rápido) quando o
 * Ultra limita (429/502/503/504) ou demora demais — o capítulo não
 * fica preso esperando o modelo lento. Raciocínio desligado
 * (enable_thinking=false), senão o modelo gasta a resposta "pensando"
 * e volta sem texto de tradução.
 *
 * Imagens: FLUX.2-klein-4b principal, 1024x1024, SEM seed — tamanhos
 * diferentes e seed são recusados pelos modelos Klein. Fallback para
 * outros modelos de imagem NVIDIA; 403 de um não bloqueia os demais.
 *
 * Prompts e validação pt-BR vivem em translation-core.ts, compartilhados
 * com o Gemini.
 */

const CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const IMAGE_BASE = "https://ai.api.nvidia.com/v1/genai";

export const TRANSLATION_MODEL =
  process.env.NVIDIA_TRANSLATION_MODEL ?? "nvidia/nemotron-3-ultra-550b-a55b";

/** Reserva rápida: entra quando o modelo principal limita ou demora. */
export const FALLBACK_TRANSLATION_MODEL =
  process.env.NVIDIA_TRANSLATION_FALLBACK_MODEL ??
  "nvidia/nemotron-3.5-lightning-30b-a3b";

/** Tempo máximo de uma chamada de tradução antes de desistir dela. */
const CHAT_TIMEOUT_MS = 120_000;

export const IMAGE_MODELS: string[] = [
  "black-forest-labs/flux-3-image-klein",
  "black-forest-labs/flux.2-klein-4b",
  "black-forest-labs/flux1-dev",
  "black-forest-labs/flux.1-dev",
].filter((m, i, arr) => arr.indexOf(m) === i);

function chatFn(apiKey: string, model: string = TRANSLATION_MODEL): ChatFn {
  return async (messages, opts = {}) => {
    // 429 = limite de requisições da conta NVIDIA: espera e tenta de novo
    // (15s, 30s, 60s, 90s) em vez de falhar o capítulo. Chamada que
    // demora demais (timeout) também vira RateLimitError, para a
    // reserva rápida poder assumir o capítulo.
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(CHAT_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: opts.temperature ?? 0.3,
            max_tokens: opts.maxTokens ?? 8192,
            stream: false,
            chat_template_kwargs: { enable_thinking: false },
          }),
          signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
        });
      } catch (err) {
        const timedOut =
          err instanceof Error &&
          (err.name === "TimeoutError" || err.name === "AbortError");
        if (!timedOut) throw err;
        if (attempt >= 1) {
          throw new RateLimitError(
            `A NVIDIA demorou demais para responder (${model}). ` +
              "O capítulo tenta a reserva rápida ou volta para a fila.",
          );
        }
        console.log(`[nvidia] timeout em ${model}, tentando de novo…`);
        await sleep(5_000);
        continue;
      }
      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        const detail = await res.text().catch(() => "");
        // Poucas esperas curtas: com pistas intercaladas (NVIDIA/Gemma),
        // vale mais girar para a próxima chave/pista do que dormir
        // minutos no limite — era isso que travava os capítulos.
        if (attempt >= 2) {
          throw new RateLimitError(
            `NVIDIA ocupada/limite (HTTP ${res.status}). ` +
              `A próxima pista assume o capítulo. ${detail.slice(0, 120)}`,
          );
        }
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs =
          retryAfter > 0
            ? Math.min(retryAfter * 1000, 45_000)
            : [10_000, 25_000][attempt];
        console.log(`[nvidia] ${res.status}, aguardando ${Math.round(waitMs / 1000)}s…`);
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new Error(`NVIDIA tradução HTTP ${res.status}: ${detail.slice(0, 300)}`);
      }
      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = json.choices?.[0]?.message?.content?.trim() ?? "";
      if (!content) throw new Error("A NVIDIA API respondeu sem texto de tradução.");
      return content;
    }
  };
}

export function translateParagraph(
  apiKey: string,
  paragraph: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  return translateParagraphWith(chatFn(apiKey), paragraph, glossary);
}

export interface ChapterTranslation {
  text: string;
  /** Modelo que de fato traduziu (principal ou reserva rápida). */
  model: string;
  usedFallback: boolean;
}

/**
 * Traduz o capítulo com o modelo principal; se ele limitar
 * (429/502/503/504) ou demorar demais, a reserva rápida (Lightning)
 * assume o capítulo inteiro em vez de ele voltar para a fila sem
 * progresso. Erro de chave (401/403) não usa a reserva: é a mesma
 * chave nos dois modelos, então o erro real sobe na hora.
 */
export async function translateChapterDetailed(
  apiKey: string,
  originalText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<ChapterTranslation> {
  try {
    const text = await translateChapterWith(
      chatFn(apiKey, TRANSLATION_MODEL),
      originalText,
      glossary,
    );
    return { text, model: TRANSLATION_MODEL, usedFallback: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const authError = /HTTP (401|403)\b/.test(message);
    if (authError || FALLBACK_TRANSLATION_MODEL === TRANSLATION_MODEL) throw err;
    console.log(
      `[nvidia] modelo principal falhou (${message.slice(0, 120)}); ` +
        `reserva rápida ${FALLBACK_TRANSLATION_MODEL} assume o capítulo.`,
    );
    const text = await translateChapterWith(
      chatFn(apiKey, FALLBACK_TRANSLATION_MODEL),
      originalText,
      glossary,
    );
    return { text, model: FALLBACK_TRANSLATION_MODEL, usedFallback: true };
  }
}

export async function translateChapter(
  apiKey: string,
  originalText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  const { text } = await translateChapterDetailed(apiKey, originalText, glossary);
  return text;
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
  maxScenes = 2,
): Promise<ScenePrompt[]> {
  // Escolher cenas é tarefa leve: modelo rápido, sem gastar o Ultra.
  return extractScenesWith(
    chatFn(apiKey, FALLBACK_TRANSLATION_MODEL),
    translatedText,
    maxScenes,
  );
}

/**
 * Juiz de estilo: a imagem saiu anime 2D ou realista/foto? Usa um
 * modelo de visão da NVIDIA com a mesma chave. Retorna null quando
 * não dá para julgar (o chamador aceita a imagem nesse caso).
 */
export async function judgeAnimeStyle(
  apiKey: string,
  image: Buffer,
): Promise<"anime" | "realistic" | null> {
  const res = await fetch(CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      model: "meta/llama-3.2-11b-vision-instruct",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Is this image a 2D anime illustration (drawn, cel shading, anime face) or a realistic, photo-like or 3D-render style image? Answer with exactly one word: ANIME or REALISTIC.",
            },
            {
              type: "image_url",
              image_url: {
                url: `data:image/jpeg;base64,${image.toString("base64")}`,
              },
            },
          ],
        },
      ],
      max_tokens: 8,
      temperature: 0,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    choices?: Array<{ message?: { content?: string } }>;
  } | null;
  const answer = (json?.choices?.[0]?.message?.content ?? "").toUpperCase();
  if (answer.includes("ANIME")) return "anime";
  if (answer.includes("REALISTIC")) return "realistic";
  return null;
}

/** Cenas importantes + aparências salvas para a IA de imagens gratuita. */
export function extractImportantScenes(
  apiKey: string,
  translatedText: string,
  knownCharacters: { name: string; appearance: string }[] = [],
  maxScenes = 2,
) {
  return extractImportantScenesWith(
    chatFn(apiKey, FALLBACK_TRANSLATION_MODEL),
    translatedText,
    knownCharacters,
    maxScenes,
  );
}

/**
 * Gera imagem com a chave NVIDIA do usuário. 1024x1024, sem seed.
 * Se um modelo recusar parâmetros (400/422), tenta só com prompt;
 * 403/sem acesso passa para o próximo modelo. Erro final lista o
 * motivo de cada modelo — nada de falhar em silêncio.
 */
export async function generateImage(
  apiKey: string,
  prompt: string,
): Promise<GeneratedImage> {
  const errors: string[] = [];
  for (const model of IMAGE_MODELS) {
    const bodies: Record<string, unknown>[] = [
      { prompt, width: 1024, height: 1024, steps: 4 },
      { prompt },
    ];
    for (const body of bodies) {
      try {
        const res = await fetch(`${IMAGE_BASE}/${model}`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        });
        if (res.status === 202) {
          const reqId = res.headers.get("nvcf-reqid");
          if (reqId) {
            for (let i = 0; i < 40; i++) {
              await new Promise((r) => setTimeout(r, 3000));
              const poll = await fetch(
                `https://api.nvcf.nvidia.com/v2/nvcf/pexec/status/${reqId}`,
                { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
              );
              if (poll.status === 200) {
                const json = (await poll.json()) as {
                  artifacts?: { base64?: string }[];
                  data?: { b64_json?: string; base64?: string }[];
                  image?: string;
                };
                const base64 =
                  json.artifacts?.[0]?.base64 ??
                  json.data?.[0]?.b64_json ??
                  json.data?.[0]?.base64 ??
                  json.image;
                if (base64 && Buffer.from(base64, "base64").length >= 20_000) {
                  return { base64, model };
                }
                errors.push(
                  base64
                    ? `${model}: imagem preta (filtro de conteúdo)`
                    : `${model}: fila terminou sem imagem`,
                );
                break;
              }
              if (poll.status !== 202) {
                errors.push(`${model}: fila HTTP ${poll.status}`);
                break;
              }
            }
          } else {
            errors.push(`${model}: 202 sem id de fila`);
          }
          break;
        }
        if (res.ok) {
          const json = (await res.json()) as {
            artifacts?: { base64?: string }[];
            data?: { b64_json?: string; base64?: string }[];
            image?: string;
          };
          const base64 =
            json.artifacts?.[0]?.base64 ??
            json.data?.[0]?.b64_json ??
            json.data?.[0]?.base64 ??
            json.image;
          if (base64 && Buffer.from(base64, "base64").length >= 20_000) {
            return { base64, model };
          }
          errors.push(
            base64
              ? `${model}: imagem preta (filtro de conteúdo)`
              : `${model}: resposta sem imagem`,
          );
          break;
        }
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        errors.push(`${model}: HTTP ${res.status} ${detail}`);
        // Só tenta o corpo simplificado em recusa de parâmetro.
        if (res.status !== 400 && res.status !== 422) break;
      } catch (err) {
        errors.push(`${model}: ${err instanceof Error ? err.message : "erro de rede"}`);
        break;
      }
    }
  }
  throw new Error(`Nenhum modelo de imagem NVIDIA respondeu. ${errors.join(" | ")}`);
}
