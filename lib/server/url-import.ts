import { dedupeConsecutiveParagraphs } from "../text";

/**
 * Importação por link de site público/livre: lê a página da obra,
 * encontra os links de capítulos e baixa o texto de cada um.
 * Só http/https públicos (sem rede interna), com limites de tamanho.
 */

function assertPublicUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Use um link http ou https.");
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(host) ||
    host === "::1"
  ) {
    throw new Error("Link de rede interna não é permitido.");
  }
  return url;
}

async function fetchText(url: URL): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "TheuzKingNovel/1.0 (importação a pedido do usuário)" },
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`O site respondeu HTTP ${res.status}.`);
  const text = await res.text();
  if (text.length > 3_000_000) throw new Error("Página grande demais.");
  return text;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function stripHtml(html: string): string {
  return dedupeConsecutiveParagraphs(
    decodeEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "")
        .replace(/<nav[\s\S]*?<\/nav>/gi, "")
        .replace(/<header[\s\S]*?<\/header>/gi, "")
        .replace(/<footer[\s\S]*?<\/footer>/gi, "")
        .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, "\n\n")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, ""),
    )
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

function chapterText(html: string): string {
  const main =
    html.match(/<article[\s\S]*?<\/article>/i)?.[0] ??
    html.match(/<main[\s\S]*?<\/main>/i)?.[0] ??
    html;
  const paragraphs = [...main.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => stripHtml(m[1]))
    .filter((p) => p.length > 20);
  const text = paragraphs.length >= 3 ? paragraphs.join("\n\n") : stripHtml(main);
  return dedupeConsecutiveParagraphs(text);
}

export interface UrlImportResult {
  title?: string;
  author?: string;
  synopsis?: string;
  chapters: { number: number; title: string; text: string }[];
  foundLinks: number;
}

export async function importFromUrl(rawUrl: string): Promise<UrlImportResult> {
  const base = assertPublicUrl(rawUrl);
  const html = await fetchText(base);

  const title =
    stripHtml(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "") ||
    stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "") ||
    undefined;

  // Links de capítulos: texto ou endereço com chapter/capítulo + número.
  const links = new Map<string, { url: URL; number: number; label: string }>();
  for (const m of html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = stripHtml(m[2]);
    const haystack = `${m[1]} ${label}`;
    const num =
      haystack.match(/(?:chapter|cap[ií]tulo|chap|ch)[^0-9]{0,12}(\d{1,5})/i)?.[1] ??
      label.match(/^\s*(\d{1,5})\s*[.\-:]/)?.[1];
    if (!num) continue;
    try {
      const url = assertPublicUrl(new URL(m[1], base).toString());
      if (url.hostname !== base.hostname) continue;
      const number = Number(num);
      if (!links.has(url.toString())) {
        links.set(url.toString(), { url, number, label: label || `Capítulo ${number}` });
      }
    } catch {
      // link inválido/interno: ignora
    }
  }

  const sorted = [...links.values()]
    .sort((a, b) => a.number - b.number)
    .slice(0, 300);

  if (sorted.length === 0) {
    // Página única: trata o próprio link como um capítulo.
    const text = chapterText(html);
    if (text.length < 500) {
      throw new Error(
        "Não encontrei capítulos nesse link. Confira se é a página da obra (com a lista de capítulos) num site público, sem login.",
      );
    }
    return {
      title,
      chapters: [{ number: 1, title: title ?? "Capítulo 1", text }],
      foundLinks: 0,
    };
  }

  const chapters: UrlImportResult["chapters"] = [];
  const queue = [...sorted];
  async function worker() {
    while (queue.length) {
      const item = queue.shift()!;
      try {
        const page = await fetchText(item.url);
        const text = chapterText(page);
        if (text.length >= 200) {
          chapters.push({ number: item.number, title: item.label, text });
        }
      } catch {
        // capítulo que falhou é pulado; a prévia mostra quantos vieram
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  chapters.sort((a, b) => a.number - b.number);
  // Renumera em sequência para a fila/leitor ficarem certinhos.
  chapters.forEach((c, i) => (c.number = i + 1));

  if (chapters.length === 0) {
    throw new Error(
      "Achei os links, mas não consegui ler o texto dos capítulos (site pode exigir login ou bloquear leitura automática).",
    );
  }
  return { title, chapters, foundLinks: sorted.length };
}
