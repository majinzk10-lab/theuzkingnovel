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

/**
 * Teto de tamanho da tradução em relação ao original. Inglês→pt-BR
 * fica perto de 1×; coreano/japonês/chinês→pt-BR fiel fica em
 * ~2,0–2,2× (medido em 17/12/2026 na tradução de Mulheres de
 * Sucesso), então o teto dessas línguas é maior.
 */
export function maxTranslationRatio(originalLanguage?: string | null): number {
  const lang = (originalLanguage ?? "").toLowerCase();
  if (lang.startsWith("ko") || lang.startsWith("ja") || lang.startsWith("zh")) return 2.8;
  return 1.6;
}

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

export interface CharacterAppearance {
  name: string;
  /** Descrição visual estável em inglês (cabelo, olhos, corpo, roupa típica). */
  appearance: string;
}

export interface SceneWithCharacters extends ScenePrompt {
  /** Nomes dos personagens que aparecem na cena. */
  characters: string[];
  /** Nome do lugar da cena (ficha fixa em novel_locations). */
  location?: string;
}

export interface LocationSheet {
  name: string;
  /** Descrição visual fixa do lugar em inglês, reutilizada palavra por palavra. */
  description: string;
}

/**
 * Escolhe as cenas IMPORTANTES do capítulo para ilustrar (pedido de
 * Matheus em 17/12/2026: "gera qualquer cena que aparecer e só as
 * importantes por capítulo", 2 por capítulo, estilo do print dele:
 * anime colorido vibrante, traço limpo, sombreamento detalhado).
 * Cenas românticas/adultas só entre adultos; cena com menor ou idade
 * ambígua nunca é escolhida para romance — troca por cena neutra.
 *
 * Também devolve a aparência dos personagens das cenas: a do texto
 * para personagens novos e a MESMA descrição salva para os já
 * conhecidos (pedido dele: "salva a aparência dos personagens, pra
 * não gerar personagens aleatórios").
 */
export async function extractImportantScenesWith(
  chat: ChatFn,
  translatedText: string,
  knownCharacters: CharacterAppearance[] = [],
  maxScenes = 5,
  knownLocations: LocationSheet[] = [],
): Promise<{ scenes: SceneWithCharacters[]; characters: CharacterAppearance[]; locations: LocationSheet[] }> {
  const paragraphs = translatedText.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const numbered = paragraphs
    .map((p, i) => `[${i}] ${p.slice(0, 400)}`)
    .join("\n\n")
    .slice(0, 14000);
  // Só os personagens citados neste capítulo entram no pedido: a
  // lista completa da obra cresce sem parar e estoura a resposta.
  const lowerText = translatedText.toLowerCase();
  const relevantKnown = knownCharacters
    .filter((c) => lowerText.includes(c.name.toLowerCase()))
    .slice(0, 12);
  const knownBlock = relevantKnown.length
    ? "Personagens já conhecidos desta obra (REUTILIZE exatamente estas aparências, sem mudar cabelo, olhos nem corpo):\n" +
      relevantKnown.map((c) => `- ${c.name}: ${c.appearance}`).join("\n") +
      "\n\n"
    : "";
  const relevantLocations = knownLocations.slice(0, 12);
  const locationsBlock = relevantLocations.length
    ? "Lugares já conhecidos desta obra (REUTILIZE exatamente estas descrições quando a cena for neles, sem mudar nada):\n" +
      relevantLocations.map((l) => `- ${l.name}: ${l.description}`).join("\n") +
      "\n\n"
    : "";
  const out = await chat(
    [
      {
        role: "system",
        content:
          "Você escolhe as cenas mais importantes de um capítulo de novel para ilustrar e registra a aparência dos personagens. O texto pode estar em português ou no idioma original (coreano, inglês etc.): entenda as cenas em qualquer idioma e escreva prompts e aparências em inglês. " +
          `REGRA DO DONO DO SITE (20/12/2026): escolha NO MÁXIMO ${maxScenes} cenas por capítulo — as ${maxScenes} mais importantes e mais bonitas do capítulo, tudo batendo com o que o texto fala. Prioridade máxima: apresentação de personagem importante (a imagem dele na apresentação) e os momentos decisivos: clímax de ação/luta, virada emocional, momento romântico ou íntimo entre adultos, descrição marcante de aparência/roupa ou lugar inesquecível. Se houver mais apresentações do que vagas, fique com as dos personagens mais importantes do capítulo. Nunca passe de ${maxScenes} cenas. ` +
          'Responda SOMENTE com JSON válido neste formato: {"scenes":[{"paragraphIndex":0,"prompt":"english image prompt","characters":["Nome"],"location":"Nome do lugar"}],"characters":[{"name":"Nome","appearance":"fixed english tag string"}],"locations":[{"name":"Nome do lugar","description":"fixed english visual description"}]}. ' +
          "CONSISTÊNCIA OBRIGATÓRIA: o mesmo personagem tem que parecer a MESMA pessoa em todas as imagens e o mesmo lugar tem que parecer o MESMO lugar. Para isso: (1) a aparência de cada personagem é uma sequência fixa de tags visuais em inglês (cor e estilo do cabelo, cor dos olhos, tom de pele, tipo de corpo, idade aparente e roupa-assinatura), sempre idêntica — personagem conhecido: copie a aparência salva palavra por palavra, sem mudar nada; (2) cada lugar recorrente ganha UMA descrição visual fixa (arquitetura, móveis, cores, iluminação típica) reutilizada palavra por palavra sempre que a cena for nele — lugar conhecido: copie a descrição salva exatamente; (3) no prompt da cena, não redescreva o rosto nem o corpo dos personagens de outro jeito: use as tags salvas e foque em ação, posição, expressão e enquadramento. " +
          "O prompt de cada cena deve ser em inglês, rico e fiel ao texto: cenário exato, ação, posição dos personagens, roupa descrita, expressão no rosto, iluminação e clima da cena — tudo como o capítulo descreve, sem inventar elementos que não estão no texto. Pense como um ilustrador de light novel escolhendo a imagem mais bonita possível daquele momento: composição marcante, fundo detalhado do lugar descrito, rostos expressivos e bem desenhados. A aparência detalhada vai no campo characters, não precisa repetir tudo no prompt. Não inclua palavras de estilo no prompt (nada de realista, foto, 3D, anime): o estilo anime é adicionado depois pelo site. " +
          "Em characters, liste TODOS os personagens nomeados que aparecem nas cenas escolhidas, com aparência visual estável em inglês: cor e estilo do cabelo, cor dos olhos, tipo de corpo, idade aparente adulta quando adulto e roupa típica. " +
          "Personagem já conhecido: copie a aparência salva exatamente como está. Personagem novo: monte a aparência a partir das descrições do capítulo (se o capítulo não descrever algo, complete de forma coerente e simples). " +
          "REGRA OBRIGATÓRIA: cena romântica ou sexual só pode ser escolhida se todos os envolvidos forem claramente adultos; se houver menor ou idade ambígua, ignore essa cena e escolha um momento neutro (aparência, lugar ou ação). " +
          "Nas cenas românticas ou íntimas entre adultos, descreva os personagens como adultos (\"adult woman\", \"adult man\") e descreva a cena de forma sugestiva e não gráfica: roupa íntima, cenário, proximidade e emoção, sem detalhes sexuais explícitos — é uma ilustração de livro, não uma descrição erótica. " +
          "Se nenhum parágrafo servir, responda {\"scenes\":[],\"characters\":[]}.",
      },
      { role: "user", content: knownBlock + locationsBlock + numbered },
    ],
    { maxTokens: 1536, temperature: 0.4 },
  );
  let parsed: {
    scenes?: SceneWithCharacters[];
    characters?: CharacterAppearance[];
    locations?: LocationSheet[];
  };
  try {
    const jsonText = out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);
    parsed = JSON.parse(jsonText) as typeof parsed;
  } catch {
    // Resposta fora do formato (recusa, texto livre, JSON cortado):
    // é falha temporária da IA, não "capítulo sem cenas" — quem
    // chama tenta de novo depois em vez de aposentar o capítulo.
    throw new Error("A IA de cenas respondeu fora do formato esperado.");
  }
  {
    const scenes = (parsed.scenes ?? [])
      .filter((s) => typeof s.prompt === "string" && s.prompt.length > 10)
      .map((s) => {
        const raw = Number(s.paragraphIndex);
        const paragraphIndex = Number.isFinite(raw)
          ? Math.min(Math.max(0, Math.trunc(raw)), Math.max(0, paragraphs.length - 1))
          : 0;
        return {
          paragraphIndex,
          prompt: s.prompt,
          characters: Array.isArray(s.characters)
            ? s.characters.filter((n) => typeof n === "string" && n.trim()).slice(0, 4)
            : [],
          location: typeof s.location === "string" && s.location.trim() ? s.location.trim() : undefined,
        };
      })
      .slice(0, maxScenes);
    const characters = (parsed.characters ?? [])
      .filter(
        (c) =>
          typeof c.name === "string" &&
          c.name.trim() &&
          typeof c.appearance === "string" &&
          c.appearance.trim().length > 10,
      )
      .map((c) => ({ name: c.name.trim(), appearance: c.appearance.trim() }))
      .slice(0, 12);
    const locations = (parsed.locations ?? [])
      .filter(
        (l) =>
          typeof l.name === "string" &&
          l.name.trim() &&
          typeof l.description === "string" &&
          l.description.trim().length > 10,
      )
      .map((l) => ({ name: l.name.trim(), description: l.description.trim() }))
      .slice(0, 12);
    return { scenes, characters, locations };
  }
}

/**
 * Pré-leitura de personagens (pedido do dono em 18/12/2026): lê um
 * capítulo e devolve as fichas de aparência dos personagens
 * importantes citados, para a obra inteira ser pré-lida antes de
 * gerar imagens — assim a aparência final (inclusive descrições
 * que só aparecem capítulos depois) já vale desde o capítulo 1.
 */
export async function extractCharacterSheetsWith(
  chat: ChatFn,
  chapterText: string,
  knownCharacters: CharacterAppearance[] = [],
): Promise<CharacterAppearance[]> {
  const text = chapterText.slice(0, 9000);
  const lowerText = text.toLowerCase();
  const relevantKnown = knownCharacters
    .filter((c) => lowerText.includes(c.name.toLowerCase()))
    .slice(0, 12);
  const knownBlock = relevantKnown.length
    ? "Personagens já conhecidos (copie a aparência salva exatamente, sem mudar):\n" +
      relevantKnown.map((c) => `- ${c.name}: ${c.appearance}`).join("\n") +
      "\n\n"
    : "";
  const out = await chat(
    [
      {
        role: "system",
        content:
          "Você monta fichas de aparência de personagens de uma novel para ilustração. O texto pode estar em português ou no idioma original: entenda em qualquer idioma e escreva as aparências em inglês. " +
          "Liste os personagens nomeados importantes que aparecem neste capítulo, com aparência visual estável em inglês: cor e estilo do cabelo, cor dos olhos, tipo de corpo, idade aparente (adulto quando adulto) e roupa típica/estilo de roupa descrito. " +
          "Personagem já conhecido: copie a aparência salva exatamente como está. Personagem novo: monte a partir das descrições do capítulo; se algo não for descrito, complete de forma coerente e simples. " +
          'Responda SOMENTE com JSON válido: {"characters":[{"name":"Nome","appearance":"stable english visual description"}]}. Se não houver personagem nomeado, responda {"characters":[]}.',
      },
      { role: "user", content: knownBlock + text },
    ],
    { maxTokens: 1024, temperature: 0.3 },
  );
  let parsed: { characters?: CharacterAppearance[] };
  try {
    const jsonText = out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1);
    parsed = JSON.parse(jsonText) as typeof parsed;
  } catch {
    throw new Error("A IA de personagens respondeu fora do formato esperado.");
  }
  return (parsed.characters ?? [])
    .filter(
      (c) =>
        typeof c.name === "string" &&
        c.name.trim() &&
        typeof c.appearance === "string" &&
        c.appearance.trim().length > 10,
    )
    .map((c) => ({ name: c.name.trim(), appearance: c.appearance.trim() }))
    .slice(0, 12);
}

/** Chave estável do nome do personagem (sem acento/caixa) para deduplicar. */
export function characterNameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Seed fixa por personagem principal: ajuda a manter o mesmo visual. */
export function characterSeed(novelId: string, characterName: string): number {
  const text = `${novelId}:${characterNameKey(characterName)}`;
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) % 1_000_000;
  }
  return hash;
}

/** Remove palavras de foto/3D que a IA de cenas possa incluir (o estilo é mangá realista colorido, não foto). */
export function sanitizeScenePrompt(prompt: string): string {
  return prompt
    .replace(/\b(photo-?realistic|photograph\w*|photo|3d render|3d|cgi)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.])/g, "$1")
    .trim();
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
