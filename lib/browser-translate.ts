/**
 * Tradução automática "pelo navegador": usa o tradutor embutido do
 * navegador quando disponível (Translator API do Chrome) e, se não
 * houver, o serviço de tradução do Google — o mesmo que o Chrome usa
 * ao traduzir páginas. Traduz parágrafo a parágrafo, mantendo a ordem.
 */

interface TranslatorLike {
  translate: (text: string) => Promise<string>;
}

async function createBrowserTranslator(
  sourceLanguage: string,
): Promise<TranslatorLike | null> {
  const w = window as unknown as {
    Translator?: {
      create: (opts: {
        sourceLanguage: string;
        targetLanguage: string;
      }) => Promise<TranslatorLike>;
      availability?: (opts: {
        sourceLanguage: string;
        targetLanguage: string;
      }) => Promise<string>;
    };
  };
  if (!w.Translator) return null;
  try {
    const availability = await w.Translator.availability?.({
      sourceLanguage,
      targetLanguage: "pt",
    });
    if (availability === "unavailable") return null;
    return await w.Translator.create({ sourceLanguage, targetLanguage: "pt" });
  } catch {
    return null;
  }
}

async function translateViaGoogle(
  text: string,
  sourceLanguage: string,
): Promise<string> {
  const url =
    "https://translate.googleapis.com/translate_a/single?client=gtx" +
    `&sl=${encodeURIComponent(sourceLanguage)}&tl=pt&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error("translate failed");
  const data = (await res.json()) as [Array<[string, string]>, ...unknown[]];
  return (data[0] ?? []).map((part) => part[0]).join("");
}

/**
 * Traduz os parágrafos mantendo a contagem (as imagens das cenas
 * continuam nos mesmos lugares). Chama onProgress a cada lote pronto.
 */
export async function translateParagraphs(
  paragraphs: string[],
  sourceLanguage: string | null,
  cacheKey: string,
  onProgress: (translated: string[]) => void,
): Promise<string[]> {
  const cacheId = `tkn-bt-${cacheKey}`;
  try {
    const cached = sessionStorage.getItem(cacheId);
    if (cached) {
      const parsed = JSON.parse(cached) as string[];
      if (parsed.length === paragraphs.length) {
        onProgress(parsed);
        return parsed;
      }
    }
  } catch {
    /* ignora */
  }

  const sl = sourceLanguage && sourceLanguage !== "pt" ? sourceLanguage : "auto";
  const browserTranslator = sl !== "auto" ? await createBrowserTranslator(sl) : null;
  const result = [...paragraphs];

  // Lotes de parágrafos (limite prático do serviço por chamada).
  const batches: number[][] = [];
  let current: number[] = [];
  let size = 0;
  paragraphs.forEach((p, i) => {
    if (size + p.length > 1400 && current.length > 0) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(i);
    size += p.length + 2;
  });
  if (current.length > 0) batches.push(current);

  for (const batch of batches) {
    const joined = batch.map((i) => paragraphs[i]).join("\n\n");
    let translated: string;
    if (browserTranslator) {
      translated = await browserTranslator.translate(joined);
    } else {
      translated = await translateViaGoogle(joined, sl);
    }
    const parts = translated.split(/\n\s*\n/);
    batch.forEach((idx, j) => {
      if (parts[j]) result[idx] = parts[j].trim();
    });
    onProgress([...result]);
  }

  try {
    sessionStorage.setItem(cacheId, JSON.stringify(result));
  } catch {
    /* ignora */
  }
  return result;
}
