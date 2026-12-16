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
  /** Linhas da fala original e proporção altura/largura da página. */
  lines: number;
  aspect: number;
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
    blocks?: Array<{
      paragraphs: Array<{
        lines: Array<{ words: TesseractWord[]; bbox: TesseractWord["bbox"] }>;
        bbox: TesseractWord["bbox"];
      }>;
    }>;
  };
}

interface TesseractWorker {
  setParameters: (params: Record<string, string>) => Promise<void>;
  recognize: (image: string) => Promise<TesseractResult>;
  terminate: () => Promise<void>;
}

interface TesseractGlobal {
  recognize: (
    image: string,
    lang: string,
    options?: Record<string, unknown>,
  ) => Promise<TesseractResult>;
  createWorker: (lang: string) => Promise<TesseractWorker>;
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
  lines: number;
}

/** Agrupa linhas do mesmo balão: só junta linhas coladas e alinhadas. */
function groupLines(
  lines: Array<{ text: string; bbox: TesseractWord["bbox"] }>,
): RawBlock[] {
  const blocks: RawBlock[] = [];
  const sorted = [...lines].sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0);
  for (const line of sorted) {
    const lineHeight = line.bbox.y1 - line.bbox.y0;
    const lineWidth = line.bbox.x1 - line.bbox.x0;
    const lineCenter = (line.bbox.x0 + line.bbox.x1) / 2;
    const target = blocks.find((b) => {
      const verticalGap = line.bbox.y0 - b.y1;
      const blockWidth = b.x1 - b.x0;
      const blockCenter = (b.x0 + b.x1) / 2;
      const overlap =
        Math.min(line.bbox.x1, b.x1) - Math.max(line.bbox.x0, b.x0);
      const aligned =
        overlap > Math.min(lineWidth, blockWidth) * 0.35 ||
        Math.abs(lineCenter - blockCenter) < Math.min(lineWidth, blockWidth) * 0.6;
      return verticalGap >= -lineHeight * 0.5 && verticalGap < lineHeight * 0.9 && aligned;
    });
    if (target) {
      target.text += ` ${line.text}`;
      target.lines += 1;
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
        lines: 1,
      });
    }
  }
  return blocks;
}

/** Remove símbolos soltos das pontas e espaços repetidos. */
function cleanText(text: string): string {
  return text
    .replace(/[^\p{L}\p{N}\s.,!?…'"()-]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[^A-Za-zÀ-ÿ0-9]+/, "")
    .trim();
}

/** Amplia a página 2x num canvas: o OCR lê bem melhor as letras. */
async function upscaleImage(src: string): Promise<{ url: string; scale: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("image load failed"));
    el.src = src;
  });
  const scale = img.naturalWidth >= 2000 ? 1 : 2;
  if (scale === 1) return { url: src, scale };
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth * scale;
  canvas.height = img.naturalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { url: src, scale: 1 };
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return { url: canvas.toDataURL("image/jpeg", 0.92), scale };
}

/**
 * Amostra os pixels da página para saber se uma palavra está sobre fundo
 * claro (balão/caixa de narração) ou sobre o desenho. Palavra sobre o
 * desenho (onomatopeia, marca d'água, ruído) não vira balão traduzido.
 * Se a imagem não puder ser lida (CORS), devolve null e nada é filtrado.
 */
async function lightBackgroundSampler(
  imageUrl: string,
): Promise<((x0: number, y0: number, x1: number, y1: number) => boolean) | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("image load failed"));
      el.src = imageUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const W = canvas.width;
    const H = canvas.height;
    const luminance = (x: number, y: number) => {
      const xi = Math.max(0, Math.min(W - 1, Math.round(x)));
      const yi = Math.max(0, Math.min(H - 1, Math.round(y)));
      const i = (yi * W + xi) * 4;
      return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    };
    return (x0, y0, x1, y1) => {
      const pad = Math.max(3, (y1 - y0) * 0.25);
      let light = 0;
      let total = 0;
      const steps = 7;
      for (let i = 0; i <= steps; i++) {
        const fx = x0 + ((x1 - x0) * i) / steps;
        const fy = y0 + ((y1 - y0) * i) / steps;
        for (const [px, py] of [
          [fx, y0 - pad],
          [fx, y1 + pad],
          [x0 - pad, fy],
          [x1 + pad, fy],
        ] as const) {
          total++;
          if (luminance(px, py) > 185) light++;
        }
      }
      return light / total >= 0.5;
    };
  } catch {
    return null;
  }
}

export async function translatePageSpeech(
  imageUrl: string,
  sourceLanguage: string | null,
  cacheKey: string,
): Promise<SpeechBlock[]> {
  const cacheId = `tkn-speech-v17-${cacheKey}`;
  try {
    const cached = sessionStorage.getItem(cacheId);
    if (cached) return JSON.parse(cached) as SpeechBlock[];
  } catch {
    /* ignora */
  }

  const [tesseract, size, onLightBackground] = await Promise.all([
    loadTesseract(),
    imageSize(imageUrl),
    lightBackgroundSampler(imageUrl),
  ]);
  const ocrLang = OCR_LANG[sourceLanguage ?? ""] ?? "eng";
  const result = await tesseract.recognize(imageUrl, ocrLang);
  const scale = 1;
  const looksLikeText = (text: string) => {
    const letters = (text.match(/\p{L}/gu) ?? []).length;
    return letters >= 3 && letters / text.length >= 0.55;
  };
  const lineInfo = (line: { words: TesseractWord[]; bbox: TesseractWord["bbox"] }) => ({
    text: cleanText(
      line.words
        .filter((w) => w.confidence > 35)
        .map((w) => w.text)
        .join(" "),
    ),
    bbox: {
      x0: line.bbox.x0 / scale,
      y0: line.bbox.y0 / scale,
      x1: line.bbox.x1 / scale,
      y1: line.bbox.y1 / scale,
    },
    confidence:
      line.words.reduce((sum, w) => sum + w.confidence, 0) /
      Math.max(1, line.words.length),
  });

  // Agrupa as PALAVRAS lidas por proximidade: palavras do mesmo balão
  // ficam perto umas das outras; o desenho gera palavras soltas e
  // fracas, que caem fora pelo tamanho/confiança do grupo.
  const allWords = (result.data.words ?? [])
    .map((w) => ({
      text: cleanText(w.text),
      confidence: w.confidence,
      x0: w.bbox.x0 / scale,
      y0: w.bbox.y0 / scale,
      x1: w.bbox.x1 / scale,
      y1: w.bbox.y1 / scale,
    }))
    .filter((w) => w.text.length >= 1 && /\p{L}/u.test(w.text))
    // Fora de balão/caixa clara é desenho: não entra na tradução.
    .filter(
      (w) =>
        !onLightBackground ||
        w.confidence >= 85 ||
        onLightBackground(w.x0, w.y0, w.x1, w.y1),
    );
  const words = allWords.filter(
    (w) =>
      (w.confidence > 25 && looksLikeText(w.text) && w.text.length >= 2) ||
      (w.confidence >= 60 && /^[\p{L}']+$/u.test(w.text)),
  );

  const parent = words.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const a = words[i];
      const b = words[j];
      const h = Math.max(a.y1 - a.y0, b.y1 - b.y0);
      const dy = Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
      const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
      if (dy < h * 1.6 && dx < h * 1.8) union(i, j);
    }
  }
  const groups = new Map<number, typeof words>();
  words.forEach((w, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), w]);
  });
  // Recupera palavrinhas fracas ("is", "we", "do") dentro da área do balão.
  const usedWords = new Set(words);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const lineH = group.reduce((s, w) => s + (w.y1 - w.y0), 0) / group.length;
    const gx0 = Math.min(...group.map((w) => w.x0)) - lineH * 0.9;
    const gy0 = Math.min(...group.map((w) => w.y0)) - lineH * 0.9;
    const gx1 = Math.max(...group.map((w) => w.x1)) + lineH * 0.9;
    const gy1 = Math.max(...group.map((w) => w.y1)) + lineH * 0.9;
    for (const w of allWords) {
      if (usedWords.has(w) || w.confidence <= 12) continue;
      const wh = w.y1 - w.y0;
      if (wh < lineH * 0.6 || wh > lineH * 1.5) continue;
      const cx = (w.x0 + w.x1) / 2;
      const cy = (w.y0 + w.y1) / 2;
      if (cx >= gx0 && cx <= gx1 && cy >= gy0 && cy <= gy1) {
        group.push(w);
        usedWords.add(w);
      }
    }
  }
  let blocks: RawBlock[] = [...groups.values()]
    .filter((group) => {
      if (group.length < 3) return false;
      const avgConf = group.reduce((s, w) => s + w.confidence, 0) / group.length;
      const strongWords = group.filter((w) => w.confidence > 60).length;
      // Fala de verdade tem palavras longas; ruído do desenho, não.
      const longWords = group.filter((w) => w.text.length >= 4).length;
      return (avgConf >= 42 || strongWords >= 3) && longWords >= 2;
    })
    .map((group) => {
      const lineH =
        group.reduce((sum, w) => sum + (w.y1 - w.y0), 0) / group.length;
      // Linhas de verdade: agrupa por centro vertical próximo e ordena.
      const byY = [...group].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
      const linesArr: (typeof group)[] = [];
      for (const w of byY) {
        const cy = (w.y0 + w.y1) / 2;
        const line = linesArr.find(
          (l) => Math.abs((l[0].y0 + l[0].y1) / 2 - cy) < lineH * 0.55,
        );
        if (line) line.push(w);
        else linesArr.push([w]);
      }
      const text = cleanText(
        linesArr
          .map((l) => [...l].sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(" "))
          .join(" "),
      );
      return {
        text,
        x0: Math.min(...group.map((w) => w.x0)),
        y0: Math.min(...group.map((w) => w.y0)),
        x1: Math.max(...group.map((w) => w.x1)),
        y1: Math.max(...group.map((w) => w.y1)),
        lines: Math.max(1, linesArr.length),
      };
    })
    .filter(
      (b) =>
        looksLikeText(b.text) &&
        b.text.length >= 8 &&
        b.x1 - b.x0 < size.width * 0.7 &&
        (!onLightBackground || onLightBackground(b.x0, b.y0, b.x1, b.y1)),
    );
  // Segunda leitura, só para achar balões que a primeira perdeu:
  // entra apenas bloco novo, fora dos já encontrados, com os mesmos filtros.
  try {
    const sparseWorker = await tesseract.createWorker(ocrLang);
    await sparseWorker.setParameters({ tessedit_pageseg_mode: "11" });
    const second = await sparseWorker.recognize(imageUrl);
    await sparseWorker.terminate();
    const extraWords = (second.data.words ?? [])
      .map((w) => ({
        text: cleanText(w.text),
        confidence: w.confidence,
        x0: w.bbox.x0 / scale,
        y0: w.bbox.y0 / scale,
        x1: w.bbox.x1 / scale,
        y1: w.bbox.y1 / scale,
      }))
      .filter(
        (w) =>
          ((w.confidence > 30 && looksLikeText(w.text) && w.text.length >= 2) ||
            (w.confidence >= 60 && /^[\p{L}']+$/u.test(w.text))) &&
          (!onLightBackground ||
            w.confidence >= 85 ||
            onLightBackground(w.x0, w.y0, w.x1, w.y1)) &&
          !blocks.some((b) => {
            const cx = (w.x0 + w.x1) / 2;
            const cy = (w.y0 + w.y1) / 2;
            return cx >= b.x0 - 6 && cx <= b.x1 + 6 && cy >= b.y0 - 6 && cy <= b.y1 + 6;
          }),
      );
    const parent2 = extraWords.map((_, i) => i);
    const find2 = (i: number): number =>
      parent2[i] === i ? i : (parent2[i] = find2(parent2[i]));
    for (let i = 0; i < extraWords.length; i++) {
      for (let j = i + 1; j < extraWords.length; j++) {
        const a = extraWords[i];
        const b = extraWords[j];
        const h = Math.max(a.y1 - a.y0, b.y1 - b.y0);
        const dy = Math.abs((a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
        const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
        if (dy < h * 1.6 && dx < h * 1.8) parent2[find2(i)] = find2(j);
      }
    }
    const groups2 = new Map<number, typeof extraWords>();
    extraWords.forEach((w, i) => {
      const root = find2(i);
      groups2.set(root, [...(groups2.get(root) ?? []), w]);
    });
    for (const group of groups2.values()) {
      if (group.length < 3) continue;
      const avgConf = group.reduce((s, w) => s + w.confidence, 0) / group.length;
      const longWords = group.filter((w) => w.text.length >= 4).length;
      if (avgConf < 40 || longWords < 2) continue;
      const lineH = group.reduce((s, w) => s + (w.y1 - w.y0), 0) / group.length;
      const byY = [...group].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
      const linesArr: (typeof group)[] = [];
      for (const w of byY) {
        const cy = (w.y0 + w.y1) / 2;
        const line = linesArr.find(
          (l) => Math.abs((l[0].y0 + l[0].y1) / 2 - cy) < lineH * 0.55,
        );
        if (line) line.push(w);
        else linesArr.push([w]);
      }
      const text = cleanText(
        linesArr
          .map((l) => [...l].sort((a, b) => a.x0 - b.x0).map((w) => w.text).join(" "))
          .join(" "),
      );
      if (!looksLikeText(text) || text.length < 8) continue;
      blocks.push({
        text,
        x0: Math.min(...group.map((w) => w.x0)),
        y0: Math.min(...group.map((w) => w.y0)),
        x1: Math.max(...group.map((w) => w.x1)),
        y1: Math.max(...group.map((w) => w.y1)),
        lines: Math.max(1, linesArr.length),
      });
    }
  } catch {
    // A primeira leitura já vale; a segunda é só reforço.
  }
  if (blocks.length === 0) throw new Error("no speech found");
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
      lines: block.lines,
      aspect: size.height / size.width,
    });
  }

  try {
    sessionStorage.setItem(cacheId, JSON.stringify(translated));
  } catch {
    /* ignora */
  }
  return translated;
}
