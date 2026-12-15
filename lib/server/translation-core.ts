import { findNonPortugueseParagraphs, isPortugueseParagraph } from "../language";
import { dedupeConsecutiveParagraphs } from "../text";

/**
 * Núcleo de tradução compartilhado entre provedores (NVIDIA e Gemini):
 * mesmos prompts, mesma validação pt-BR parágrafo a parágrafo com
 * retradução, mesmas cenas/prompts de imagem. Cada provedor só fornece
 * a função de chat (texto) e a de imagem.
 */

/** Limite de requisições do provedor (HTTP 429): esperar, não falhar. */
export class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitError";
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Contaminação de modelo: conversa de IA misturada na tradução
 * ("como modelo de linguagem", recusas, "aqui está a tradução" etc.).
 * Só padrões fortes de meta-conversa — diálogo de personagem comum
 * ("desculpe", "não posso ir") não casa com estes padrões.
 * Retorna o trecho encontrado, ou null se o texto está limpo.
 */
const CONTAMINATION_PATTERNS: RegExp[] = [
  /como (um )?modelo de linguagem/i,
  /como (uma )?intelig[êe]ncia artificial/i,
  /sou (um|uma) (modelo de linguagem|intelig[êe]ncia artificial|ia\b)/i,
  /n[ãa]o posso (fornecer|traduzir|reproduzir|ajudar|continuar|completar|gerar)/i,
  /desculpe,? (mas )?(n[ãa]o posso|n[ãa]o consigo)/i,
  /resumo geral dos acontecimentos/i,
  /devido a restri[çc][õo]es de direitos autorais/i,
  /aqui est[áa] (a|o) (tradu[çc][ãa]o|texto traduzido)/i,
  /segue (a|o) (tradu[çc][ãa]o|texto traduzido)/i,
  /(estou )?pronto para traduzir/i,
  /aguardando (o|seu) (texto|cap[íi]tulo|trecho)/i,
  /(pode|favor) (enviar|colar|fornecer) o (texto|cap[íi]tulo|trecho)/i,
  /criado por pesquisadores/i,
  /as an ai( language model)?/i,
  /i (can'?t|cannot) (translate|help|provide|complete)/i,
  /here is the translation/i,
  /i apologize,? but/i,
];

export function findModelContamination(text: string): string | null {
  for (const pattern of CONTAMINATION_PATTERNS) {
    const match = text.match(pattern);
    if (match) return match[0];
  }
  return null;
}

export type ChatFn = (
  messages: { role: string; content: string }[],
  opts?: { maxTokens?: number; temperature?: number },
) => Promise<string>;

export interface GeneratedImage {
  base64: string;
  model: string;
}

export interface ScenePrompt {
  paragraphIndex: number;
  prompt: string;
}

export const TRANSLATE_SYSTEM = [
  "Você é um tradutor literário profissional.",
  "Traduza o texto para português brasileiro (pt-BR), fielmente, sem censurar",
  "nem suavizar conteúdo adulto (+18) quando ele existir no original.",
  "Preserve nomes próprios, quebras de parágrafo e diálogos.",
  "Mantenha exatamente o mesmo número de parágrafos do original, na mesma ordem.",
  "Nunca repita um parágrafo, nunca junte dois parágrafos em um, nunca invente texto.",
  "Mantenha os nomes de personagens e lugares sempre iguais em todo o capítulo.",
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

export async function translateParagraphWith(
  chat: ChatFn,
  paragraph: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<string> {
  const glossaryText = glossary.length
    ? `\nGlossário obrigatório: ${glossary.map((g) => `${g.term} = ${g.translation}`).join("; ")}`
    : "";
  return chat([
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
export async function translateChapterWith(
  chat: ChatFn,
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
  const translatedChunks = await mapLimit(chunks, 2, async (chunk) => {
    const out = await chat([
      { role: "system", content: TRANSLATE_SYSTEM + glossaryText },
      { role: "user", content: chunk.join("\n\n") },
    ]);
    const parts = out.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    // Se o modelo juntou/dividiu parágrafos, retraduz um a um para alinhar.
    if (parts.length !== chunk.length) {
      return mapLimit(chunk, 1, (p) => translateParagraphWith(chat, p, glossary));
    }
    return parts;
  });

  const result = translatedChunks.flat();

  for (let round = 0; round < 2; round++) {
    const badIndexes = result
      .map((p, i) => (isPortugueseParagraph(p) ? -1 : i))
      .filter((i) => i >= 0);
    if (badIndexes.length === 0) break;
    const fixed = await mapLimit(badIndexes, 1, async (i) => {
      // Retraduz a partir do original quando alinhado; senão, do trecho atual.
      const source = paragraphs[i] ?? result[i];
      return translateParagraphWith(chat, source, glossary);
    });
    badIndexes.forEach((idx, k) => {
      result[idx] = fixed[k];
    });
  }

  const fullText = result.join("\n\n");
  // Recusa, resumo ou conversa de IA misturada nunca é publicado.
  const contamination = findModelContamination(fullText);
  if (contamination) {
    throw new Error(
      `O modelo misturou conversa de IA na tradução ("${contamination}"). Capítulo não publicado; tente de novo.`,
    );
  }
  if (fullText.length < originalText.length * 0.35) {
    throw new Error(
      "Tradução muito curta comparada ao original (possível resumo/recusa). Capítulo não publicado.",
    );
  }
  // Texto inventado (cenas que não existem no original) estica a
  // tradução bem além do original: pt-BR fica perto do tamanho do
  // inglês, então um excesso grande é sinal de contaminação.
  if (fullText.length > originalText.length * 1.6) {
    throw new Error(
      "Tradução muito maior que o original (possível texto inventado pelo modelo). Capítulo não publicado; tente de novo.",
    );
  }
  const finalParagraphs = fullText
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (finalParagraphs.length > paragraphs.length * 1.5 + 3) {
    throw new Error(
      "Tradução com parágrafos demais comparada ao original (possível texto inventado pelo modelo). Capítulo não publicado; tente de novo.",
    );
  }
  const remaining = findNonPortugueseParagraphs(fullText);
  if (remaining.length > 0) {
    throw new Error(
      `Tradução incompleta: ${remaining.length} parágrafo(s) continuam em outra língua ` +
        `(índices ${remaining.map((r) => r.index).join(", ")}). Tente novamente.`,
    );
  }
  return dedupeConsecutiveParagraphs(result.join("\n\n"));
}

/** Repara só os parágrafos em outra língua, sem tocar nos demais nem nas imagens. */
export async function repairNonPortugueseParagraphsWith(
  chat: ChatFn,
  currentText: string,
  glossary: { term: string; translation: string }[] = [],
): Promise<{ text: string; repaired: number }> {
  const paragraphs = currentText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const bad = paragraphs
    .map((p, i) => (isPortugueseParagraph(p) ? -1 : i))
    .filter((i) => i >= 0);
  if (bad.length === 0) return { text: currentText, repaired: 0 };
  const fixed = await mapLimit(bad, 1, (i) =>
    translateParagraphWith(chat, paragraphs[i], glossary),
  );
  bad.forEach((idx, k) => {
    paragraphs[idx] = fixed[k];
  });
  return { text: paragraphs.join("\n\n"), repaired: bad.length };
}

/** Escolhe momentos de aparência/roupa/estilo e monta prompts de imagem. */
export async function extractScenesWith(
  chat: ChatFn,
  translatedText: string,
  maxScenes = 3,
): Promise<ScenePrompt[]> {
  const paragraphs = translatedText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const numbered = paragraphs
    .map((p, i) => `[${i}] ${p.slice(0, 400)}`)
    .join("\n\n")
    .slice(0, 12000);
  const out = await chat(
    [
      {
        role: "system",
        content:
          "Você escolhe cenas para ilustrar um capítulo de novel. " +
          `Escolha até ${maxScenes} parágrafos onde aparência, roupa ou estilo de personagem são descritos. ` +
          'Responda SOMENTE com JSON válido: [{"paragraphIndex":0,"prompt":"english image prompt"}]. ' +
          "O prompt deve ser em inglês, descrevendo personagem, roupa fiel ao texto (inclusive roupa íntima quando descrita, sem nudez explícita), cenário e clima, " +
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
  return `${prompt}. High-quality semi-realistic anime illustration like a light novel art insert, detailed hair, eyes, clothing and body proportions, clean line art, soft shading, vivid colors, cinematic lighting, full scene composition, no text, no speech bubbles, no watermark.`;
}
