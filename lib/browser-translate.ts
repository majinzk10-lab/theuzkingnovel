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

/**
 * Gemini Nano embutido no navegador da pessoa (Chrome): traduz e
 * corrige pequenos erros de leitura, tudo no aparelho dela.
 */
async function translateViaGeminiNano(text: string): Promise<string> {
  const w = window as unknown as {
    LanguageModel?: {
      availability?: () => Promise<string>;
      create: (opts?: Record<string, unknown>) => Promise<{
        prompt: (input: string) => Promise<string>;
        destroy?: () => void;
      }>;
    };
  };
  if (!w.LanguageModel) throw new Error("gemini nano unavailable");
  const availability = await w.LanguageModel.availability?.();
  if (availability && availability !== "available" && availability !== "downloadable") {
    throw new Error("gemini nano unavailable");
  }
  const session = await w.LanguageModel.create();
  try {
    const out = await session.prompt(
      `Traduza o texto a seguir para português brasileiro, corrigindo pequenos erros de leitura (letras trocadas) sem mudar o sentido. Responda só com a tradução, sem explicações:\n\n${text}`,
    );
    const cleaned = out.trim();
    if (!cleaned) throw new Error("gemini nano empty");
    return cleaned;
  } finally {
    session.destroy?.();
  }
}

/** Traduz um texto avulso (ex.: uma fala lida da página do manhwa). */
export async function translateText(
  text: string,
  sourceLanguage: string | null,
): Promise<string> {
  const sl = sourceLanguage && sourceLanguage !== "pt" ? sourceLanguage : "auto";
  if (sl !== "auto") {
    const browserTranslator = await createBrowserTranslator(sl);
    if (browserTranslator) {
      try {
        return await browserTranslator.translate(text);
      } catch {
        /* tenta o próximo */
      }
    }
  }
  try {
    return await translateViaGeminiNano(text);
  } catch {
    /* tenta o próximo */
  }
  try {
    return await translateViaGoogle(text, sl);
  } catch {
    /* tenta o próximo */
  }
  if (sl !== "auto") return translateViaMyMemory(text, sl);
  throw new Error("all translators failed");
}

export async function translateParagraphs(
  paragraphs: string[],
  sourceLanguage: string | null,
  cacheKey: string,
  onProgress: (translated: string[]) => void,
): Promise<string[]> {
  const cacheId = `tkn-bt2-${cacheKey}`;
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
  let failures = 0;

  // Parágrafo a parágrafo (sem juntar), para a tradução nunca desalinhar.
  const translateOne = async (text: string): Promise<string> => {
    if (browserTranslator) {
      try {
        return await browserTranslator.translate(text);
      } catch {
        /* tenta o próximo */
      }
    }
    try {
      return await translateViaGoogle(text, sl);
    } catch {
      /* tenta o próximo */
    }
    if (sl !== "auto") return translateViaMyMemory(text, sl);
    throw new Error("all translators failed");
  };

  const CONCURRENCY = 4;
  let nextIndex = 0;
  const worker = async () => {
    while (nextIndex < paragraphs.length) {
      const i = nextIndex++;
      const original = paragraphs[i];
      // Códigos/marcas d'água (sequências longas sem espaços) não são
      // texto da história: some no modo traduzido (o Original mantém).
      if (/^\S{40,}$/.test(original.trim())) {
        result[i] = "";
        continue;
      }
      try {
        const translated = await translateOne(original);
        if (translated && translated.trim() !== original.trim()) {
          result[i] = translated.trim();
          translatedAny = true;
        }
      } catch {
        failures++;
      }
      onProgress([...result]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, paragraphs.length) }, worker),
  );
  if (!translatedAny || failures > paragraphs.length / 2) {
    throw new Error("translation mostly failed");
  }

  if (!translatedAny) throw new Error("nothing translated");
  try {
    sessionStorage.setItem(cacheId, JSON.stringify(result));
  } catch {
    /* ignora */
  }
  return result;
}
