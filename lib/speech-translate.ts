/**
 * Tradução das falas de páginas de manhwa/mangá: lê o texto da página
 * com OCR no próprio navegador (Tesseract.js), traduz cada balão e
 * devolve os blocos com posição para desenhar a tradução por cima da
 * fala original (cobrindo o texto no outro idioma).
 */
import { translateText } from "./browser-translate";

export interface SpeechBlock {
  text: string;
  translated: string;
  /** Posição em % da largura/altura da página. */
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TesseractWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

interface TesseractResult {
  data: {
    words?: TesseractWord[];
    lines?: Array<{ words: TesseractWord[]; bbox: TesseractWord["bbox"] }>;
  };
}

interface TesseractGlobal {
  recognize: (
    image: string,
    lang: string,
    options?: Record<string, unknown>,
  ) => Promise<TesseractResult>;
}

let tesseractPromise: Promise<TesseractGlobal> | null = null;

function loadTesseract(): Promise<TesseractGlobal> {
  if (!tesseractPromise) {
    tesseractPromise = new Promise((resolve, reject) => {
      const w = window as unknown as { Tesseract?: TesseractGlobal };
      if (w.Tesseract) {
        resolve(w.Tesseract);
        return;
      }
      const script = document.createElement("script");
      script.src =
        "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
      script.onload = () => {
        if (w.Tesseract) resolve(w.Tesseract);
        else reject(new Error("tesseract failed to load"));
      };
      script.onerror = () => reject(new Error("tesseract failed to load"));
      document.head.appendChild(script);
    });
  }
  return tesseractPromise;
}

const OCR_LANG: Record<string, string> = {
  en: "eng",
  ko: "kor",
  ja: "jpn",
  zh: "chi_sim",
  es: "spa",
};

function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("image load failed"));
    img.src = src;
  });
}

interface RawBlock {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Agrupa linhas próximas (mesmo balão) em blocos de fala. */
function groupLines(
  lines: Array<{ text: string; bbox: TesseractWord["bbox"] }>,
  pageWidth: number,
): RawBlock[] {
  const blocks: RawBlock[] = [];
  const sorted = [...lines].sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  for (const line of sorted) {
    const lineHeight = line.bbox.y1 - line.bbox.y0;
    const target = blocks.find((b) => {
      const verticalGap = line.bbox.y0 - b.y1;
      const horizontalOverlap =
        Math.min(line.bbox.x1, b.x1) - Math.max(line.bbox.x0, b.x0);
      const sameColumn = horizontalOverlap > -pageWidth * 0.08;
      return verticalGap >= -lineHeight && verticalGap < lineHeight * 1.6 && sameColumn;
    });
    if (target) {
      target.text += ` ${line.text}`;
      target.x0 = Math.min(target.x0, line.bbox.x0);
      target.y0 = Math.min(target.y0, line.bbox.y0);
      target.x1 = Math.max(target.x1, line.bbox.x1);
      target.y1 = Math.max(target.y1, line.bbox.y1);
    } else {
      blocks.push({
        text: line.text,
        x0: line.bbox.x0,
        y0: line.bbox.y0,
        x1: line.bbox.x1,
        y1: line.bbox.y1,
      });
    }
  }
  return blocks;
}

export async function translatePageSpeech(
  imageUrl: string,
  sourceLanguage: string | null,
  cacheKey: string,
): Promise<SpeechBlock[]> {
  const cacheId = `tkn-speech-v3-${cacheKey}`;
  try {
    const cached = sessionStorage.getItem(cacheId);
    if (cached) return JSON.parse(cached) as SpeechBlock[];
  } catch {
    /* ignora */
  }

  const [tesseract, size] = await Promise.all([
    loadTesseract(),
    imageSize(imageUrl),
  ]);
  const ocrLang = OCR_LANG[sourceLanguage ?? ""] ?? "eng";
  const result = await tesseract.recognize(imageUrl, ocrLang, {
    tessedit_pageseg_mode: "11",
  });
  const looksLikeText = (text: string) => {
    const letters = (text.match(/\p{L}/gu) ?? []).length;
    return letters >= 3 && letters / text.length >= 0.55;
  };
  const rawLines = (result.data.lines ?? [])
    .map((line) => ({
      text: line.words.map((w) => w.text).join(" ").trim(),
      bbox: line.bbox,
      confidence:
        line.words.reduce((sum, w) => sum + w.confidence, 0) /
        Math.max(1, line.words.length),
    }))
    .filter(
      (line) =>
        line.text.length >= 3 && line.confidence > 62 && looksLikeText(line.text),
    );

  const blocks = groupLines(rawLines, size.width).filter((b) => looksLikeText(b.text));
  const translated: SpeechBlock[] = [];
  for (const block of blocks) {
    let text = block.text;
    try {
      text = (await translateText(block.text, sourceLanguage)).trim() || block.text;
    } catch {
      /* mantém o texto lido */
    }
    if (!looksLikeText(text)) continue;
    translated.push({
      text: block.text,
      translated: text,
      left: (block.x0 / size.width) * 100,
      top: (block.y0 / size.height) * 100,
      width: ((block.x1 - block.x0) / size.width) * 100,
      height: ((block.y1 - block.y0) / size.height) * 100,
    });
  }

  try {
    sessionStorage.setItem(cacheId, JSON.stringify(translated));
  } catch {
    /* ignora */
  }
  return translated;
}
