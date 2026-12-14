/**
 * Divisor de obras em .txt: detecta capítulos pelos títulos
 * (Capítulo 1, Chapter 2, Parte 3, Prólogo, Epílogo...) e, se não
 * houver títulos, fatia em partes por tamanho em fronteiras de parágrafo.
 */

export interface ImportedChapter {
  number: number;
  title: string;
  text: string;
}

export interface TxtImportResult {
  title?: string;
  author?: string;
  chapters: ImportedChapter[];
}

const HEADING_RE =
  /^\s*(cap[íi]tulo|chapter|parte|part|pr[óo]logo|prologue|ep[íi]logo|epilogue|volume|livro|book|se[çc][ãa]o|section)\b[^\n]{0,80}$/i;

const NUMBERED_HEADING_RE =
  /^\s*(?:cap[íi]tulo|chapter|parte|part)?\s*(\d{1,4})\s*(?:[-–—:.]\s*)?([^\n]{0,70})$/i;

function isHeadingLine(line: string): boolean {
  const clean = line.trim();
  if (!clean || clean.length > 90) return false;
  if (HEADING_RE.test(clean)) return true;
  // Linha curta começando com número e sem ponto final de frase longa.
  const m = clean.match(NUMBERED_HEADING_RE);
  if (m && clean.length <= 70 && !/[.!?]$/.test(clean.replace(/\d+$/, ""))) {
    // Evita confundir ano solto ou número de página.
    const n = Number(m[1]);
    if (n > 0 && n < 5000 && (m[2]?.trim().length ?? 0) >= 0) {
      return /cap|chapter|parte|part/i.test(clean) || clean.length < 60;
    }
  }
  return false;
}

export function splitTxtIntoChapters(
  raw: string,
  opts: { fallbackChunkChars?: number } = {},
): TxtImportResult {
  const text = raw.replace(/\r\n?/g, "\n").replace(/\uFEFF/g, "").trim();
  if (!text) return { chapters: [] };

  const lines = text.split("\n");
  // Título/autor heurísticos nas primeiras linhas não vazias, se forem curtas
  // e seguidas de linha em branco.
  let title: string | undefined;
  let author: string | undefined;
  let startIdx = 0;
  const firstNonEmpty = lines.findIndex((l) => l.trim().length > 0);
  if (firstNonEmpty >= 0) {
    const first = lines[firstNonEmpty].trim();
    const secondIdx = lines.findIndex(
      (l, i) => i > firstNonEmpty && l.trim().length > 0,
    );
    if (first.length <= 80 && !isHeadingLine(first) && secondIdx > firstNonEmpty + 1) {
      title = first;
      startIdx = secondIdx;
      const second = lines[secondIdx].trim();
      const authorMatch = second.match(/^(?:autor|author|por|by)\s*[:\-]?\s*(.+)$/i);
      if (authorMatch && second.length <= 80) {
        author = authorMatch[1].trim();
        const nextIdx = lines.findIndex(
          (l, i) => i > secondIdx && l.trim().length > 0,
        );
        if (nextIdx > 0) startIdx = nextIdx;
      }
    }
  }

  const body = lines.slice(startIdx);
  const chapters: ImportedChapter[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];

  const flush = () => {
    const chapterText = currentLines.join("\n").trim();
    if (!chapterText && !currentTitle) return;
    chapters.push({
      number: chapters.length + 1,
      title: currentTitle ?? `Capítulo ${chapters.length + 1}`,
      text: chapterText,
    });
    currentLines = [];
  };

  for (const line of body) {
    if (isHeadingLine(line)) {
      flush();
      currentTitle = line.trim();
    } else {
      currentLines.push(line);
    }
  }
  flush();

  const meaningful = chapters.filter((c) => c.text.length > 0);
  if (meaningful.length >= 2) {
    return { title, author, chapters: meaningful.map((c, i) => ({ ...c, number: i + 1 })) };
  }

  // Sem títulos detectáveis: fatia por tamanho em fronteiras de parágrafo.
  const chunkSize = opts.fallbackChunkChars ?? 8000;
  const fullText = body.join("\n").trim();
  if (!fullText) return { title, author, chapters: [] };
  if (fullText.length <= chunkSize) {
    return {
      title,
      author,
      chapters: [{ number: 1, title: "Capítulo 1", text: fullText }],
    };
  }
  const paragraphs = fullText.split(/\n{2,}/);
  const parts: ImportedChapter[] = [];
  let buffer = "";
  for (const p of paragraphs) {
    if (buffer.length + p.length > chunkSize && buffer.length > 0) {
      parts.push({
        number: parts.length + 1,
        title: `Parte ${parts.length + 1}`,
        text: buffer.trim(),
      });
      buffer = "";
    }
    buffer += (buffer ? "\n\n" : "") + p;
  }
  if (buffer.trim()) {
    parts.push({
      number: parts.length + 1,
      title: `Parte ${parts.length + 1}`,
      text: buffer.trim(),
    });
  }
  return { title, author, chapters: parts };
}
