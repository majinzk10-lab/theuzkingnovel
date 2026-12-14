import { findNonPortugueseParagraphs, isPortugueseParagraph } from "../language";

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
 */

const CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const IMAGE_BASE = "https://ai.api.nvidia.com/v1/genai";

export const TRANSLATION_MODEL =
  process.env.NVIDIA_TRANSLATION_MODEL ?? "nvidia/nemotron-3.5-lightning-30b-a3b";

export const IMAGE_MODELS: string[] = [
  process.env.NVIDIA_IMAGE_MODEL ?? "black-forest-labs/flux.2-klein-4b",
  "black-forest-labs/flux-3-image-klein",
  "stabilityai/stable-diffusion-3.5-large",
  "stabilityai/stable-diffusion-xl",
].filter((m, i, arr) => arr.indexOf(m) === i);

async function chat(
  apiKey: string,
  messages: { role: string; content: string }[],
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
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

const TRANSLATE_SYSTEM = [
  "Você é um tradutor literário profissional.",
  "Traduza o texto para português brasileiro (pt-BR), fielmente, sem censurar",
  "nem suavizar conteúdo adulto (+18) quando ele existir no original.",
  "Preserve nomes próprios, quebras de parágrafo e diálogos.",
  "Responda SOMENTE com a tradução, sem comentários, sem o texto original.",
].join(" ");

function chunkParagraphs(paragraphs: string[], maxChars = 6000): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const p of paragraphs) {
    if (size + p.length > maxChars && current.length > 0) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += p.length + 2;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

export async function translateParagraph(
  apiKey: string,
  paragraph: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  const glossaryText = glossary.length
    ? `\nGlossário obrigatório: ${glossary.map((g) => `${g.term} = ${g.translation}`).join("; ")}`
    : "";
  return chat(apiKey, [
    { role: "system", content: TRANSLATE_SYSTEM + glossaryText },
    { role: "user", content: paragraph },
  ]);
}

/**
 * Traduz o capítulo inteiro e valida o idioma parágrafo a parágrafo:
 * trecho que voltar em outra língua é retraduzido (até 2 rodadas).
 * Capítulo misturado nunca é devolvido como concluído sem aviso:
 * se ainda restar trecho não-pt, lança erro listando os índices.
 */
export async function translateChapter(
  apiKey: string,
  originalText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  const paragraphs = originalText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) throw new Error("Capítulo sem texto para traduzir.");

  const glossaryText = glossary.length
    ? `\nGlossário obrigatório: ${glossary.map((g) => `${g.term} = ${g.translation}`).join("; ")}`
    : "";

  const chunks = chunkParagraphs(paragraphs);
  const translatedChunks = await mapLimit(chunks, 3, async (chunk) => {
    const out = await chat(apiKey, [
      { role: "system", content: TRANSLATE_SYSTEM + glossaryText },
      { role: "user", content: chunk.join("\n\n") },
    ]);
    const parts = out.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    // Se o modelo juntou/dividiu parágrafos, retraduz um a um para alinhar.
    if (parts.length !== chunk.length) {
      return mapLimit(chunk, 3, (p) => translateParagraph(apiKey, p, glossary));
    }
    return parts;
  });

  let result = translatedChunks.flat();

  for (let round = 0; round < 2; round++) {
    const badIndexes = result
      .map((p, i) => (isPortugueseParagraph(p) ? -1 : i))
      .filter((i) => i >= 0);
    if (badIndexes.length === 0) break;
    const fixed = await mapLimit(badIndexes, 3, async (i) => {
      // Retraduz a partir do original quando alinhado; senão, do trecho atual.
      const source = paragraphs[i] ?? result[i];
      return translateParagraph(apiKey, source, glossary);
    });
    badIndexes.forEach((idx, k) => {
      result[idx] = fixed[k];
    });
  }

  const remaining = findNonPortugueseParagraphs(result.join("\n\n"));
  if (remaining.length > 0) {
    throw new Error(
      `Tradução incompleta: ${remaining.length} parágrafo(s) continuam em outra língua ` +
        `(índices ${remaining.map((r) => r.index).join(", ")}). Tente novamente.`,
    );
  }
  return result.join("\n\n");
}

/** Repara só os parágrafos em outra língua, sem tocar nos demais nem nas imagens. */
export async function repairNonPortugueseParagraphs(
  apiKey: string,
  currentText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<{ text: string; repaired: number }> {
  const paragraphs = currentText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const bad = paragraphs
    .map((p, i) => (isPortugueseParagraph(p) ? -1 : i))
    .filter((i) => i >= 0);
  if (bad.length === 0) return { text: currentText, repaired: 0 };
  const fixed = await mapLimit(bad, 3, (i) =>
    translateParagraph(apiKey, paragraphs[i], glossary),
  );
  bad.forEach((idx, k) => {
    paragraphs[idx] = fixed[k];
  });
  return { text: paragraphs.join("\n\n"), repaired: bad.length };
}

export interface ScenePrompt {
  paragraphIndex: number;
  prompt: string;
}

/** Escolhe momentos de aparência/roupa/estilo e monta prompts de imagem. */
export async function extractScenes(
  apiKey: string,
  translatedText: string,
  maxScenes = 3,
): Promise<ScenePrompt[]> {
  const paragraphs = translatedText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const numbered = paragraphs
    .map((p, i) => `[${i}] ${p.slice(0, 400)}`)
    .join("\n\n")
    .slice(0, 12000);
  const out = await chat(
    apiKey,
    [
      {
        role: "system",
        content:
          "Você escolhe cenas para ilustrar um capítulo de novel. " +
          `Escolha até ${maxScenes} parágrafos onde aparência, roupa ou estilo de personagem são descritos. ` +
          'Responda SOMENTE com JSON válido: [{"paragraphIndex":0,"prompt":"english image prompt"}]. ' +
          "O prompt deve ser em inglês, descrevendo personagem, roupa, cenário e clima, " +
          "estilo Semi-Realistic Digital Anime Art, sem texto na imagem. " +
          "Se nenhum parágrafo servir, responda [].",
      },
      { role: "user", content: numbered },
    ],
    { maxTokens: 1024, temperature: 0.4 },
  );
  try {
    const jsonText = out.slice(out.indexOf("["), out.lastIndexOf("]") + 1);
    const parsed = JSON.parse(jsonText) as ScenePrompt[];
    return parsed
      .filter(
        (s) =>
          Number.isInteger(s.paragraphIndex) &&
          s.paragraphIndex >= 0 &&
          s.paragraphIndex < paragraphs.length &&
          typeof s.prompt === "string" &&
          s.prompt.length > 10,
      )
      .slice(0, maxScenes);
  } catch {
    return [];
  }
}

export interface GeneratedImage {
  base64: string;
  model: string;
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
        if (res.ok) {
          const json = (await res.json()) as {
            artifacts?: { base64?: string }[];
          };
          const base64 = json.artifacts?.[0]?.base64;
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

export function coverPrompt(title: string, synopsis?: string | null): string {
  return [
    `Book cover illustration, Semi-Realistic Digital Anime Art, dramatic lighting,`,
    `for a novel titled "${title}".`,
    synopsis ? `Mood and theme: ${synopsis.slice(0, 300)}.` : "",
    `The title text "${title}" written large and legible at the top of the cover,`,
    `only that text, no other words, no watermark.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function scenePrompt(prompt: string): string {
  return `${prompt}. Semi-Realistic Digital Anime Art, detailed clothing and hair, cinematic lighting, no text, no speech bubbles, no watermark.`;
}
