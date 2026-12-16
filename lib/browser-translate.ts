/**
 * Tradução automática "pelo navegador": usa o tradutor embutido do
 * navegador quando disponível (Translator API do Chrome) e, se não
 * houver, os serviços de tradução do Google/MyMemory — os mesmos que
 * os navegadores usam ao traduzir páginas. Mantém a ordem e a
 * contagem dos parágrafos (as imagens continuam nos mesmos lugares).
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
  if (!res.ok) throw new Error("google translate failed");
  const data = (await res.json()) as [Array<[string, string]>, ...unknown[]];
  const out = (data[0] ?? []).map((part) => part[0]).join("");
  if (!out) throw new Error("google translate empty");
  return out;
}

async function translateViaMyMemory(
  text: string,
  sourceLanguage: string,
): Promise<string> {
  // MyMemory aceita ~500 caracteres por chamada: quebra em pedaços.
  const chunks: string[] = [];
  let current = "";
  for (const sentence of text.split(/(?<=[.!?…。])\s+/)) {
    if (current.length + sentence.length > 450 && current) {
      chunks.push(current);
      current = "";
    }
    current += (current ? " " : "") + sentence;
  }
  if (current) chunks.push(current);
  const out: string[] = [];
  for (const chunk of chunks) {
    const url =
      "https://api.mymemory.translated.net/get" +
      `?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(sourceLanguage)}|pt`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("mymemory failed");
    const data = (await res.json()) as {
      responseData?: { translatedText?: string };
    };
    const translated = data.responseData?.translatedText ?? "";
    if (!translated || translated.startsWith("MYMEMORY WARNING")) {
      throw new Error("mymemory quota");
    }
    out.push(translated);
  }
  return out.join(" ");
}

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
  let translatedAny = false;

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
    let translated: string | null = null;
    if (browserTranslator) {
      try {
        translated = await browserTranslator.translate(joined);
      } catch {
        translated = null;
      }
    }
    if (!translated) {
      try {
        translated = await translateViaGoogle(joined, sl);
      } catch {
        translated = null;
      }
    }
    if (!translated && sl !== "auto") {
      translated = await translateViaMyMemory(joined, sl);
    }
    if (!translated) throw new Error("all translators failed");
    translatedAny = true;
    const parts = translated.split(/\n\s*\n/);
    batch.forEach((idx, j) => {
      if (parts[j]) result[idx] = parts[j].trim();
    });
    onProgress([...result]);
  }

  if (!translatedAny) throw new Error("nothing translated");
  try {
    sessionStorage.setItem(cacheId, JSON.stringify(result));
  } catch {
    /* ignora */
  }
  return result;
}
