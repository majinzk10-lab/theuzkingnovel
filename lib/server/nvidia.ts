import {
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
 * Tradução: Nemotron 3.5 Lightning (rápido). NÃO usar o Nemotron 3
 * Ultra: lento demais para capítulos. Raciocínio desligado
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

export const IMAGE_MODELS: string[] = [
  "black-forest-labs/flux-3-image-klein",
  "black-forest-labs/flux.2-klein-4b",
  "black-forest-labs/flux1-dev",
  "black-forest-labs/flux.1-dev",
].filter((m, i, arr) => arr.indexOf(m) === i);

function chatFn(apiKey: string): ChatFn {
  return async (messages, opts = {}) => {
    // 429 = limite de requisições da conta NVIDIA: espera e tenta de novo
    // (15s, 30s, 60s, 90s) em vez de falhar o capítulo.
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model: TRANSLATION_MODEL,
        messages,
        temperature: opts.temperature ?? 0.3,
        max_tokens: opts.maxTokens ?? 8192,
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
      if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
        const detail = await res.text().catch(() => "");
        if (attempt >= 4) {
          throw new RateLimitError(
            `NVIDIA ocupada/limite (HTTP ${res.status}). ` +
              `O capítulo volta para a fila e continua depois. ${detail.slice(0, 120)}`,
          );
        }
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs =
          retryAfter > 0 ? retryAfter * 1000 : [15_000, 30_000, 60_000, 90_000][attempt];
        console.log(`[nvidia] 429, aguardando ${Math.round(waitMs / 1000)}s…`);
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
                if (base64) return { base64, model };
                errors.push(`${model}: fila terminou sem imagem`);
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
          if (base64) return { base64, model };
          errors.push(`${model}: resposta sem imagem`);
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
