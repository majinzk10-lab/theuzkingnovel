import JSZip from "jszip";
import { dedupeConsecutiveParagraphs } from "./text";

/**
 * Validação e extração básica de EPUB no navegador.
 * Limites desta fase (documentados no README): extrai metadados
 * (título/autor/sinopse/capa) e capítulos em texto a partir dos
 * arquivos XHTML do spine; EPUB só de imagens (mangá) é recusado.
 * EPUBs com DRM ou estrutura muito fora do padrão podem falhar —
 * nesses casos o usuário deve usar outro EPUB em texto.
 */

export interface EpubChapter {
  number: number;
  title: string;
  text: string;
  images?: string[];
}

export interface EpubImportResult {
  title?: string;
  author?: string;
  synopsis?: string;
  language?: string;
  coverDataUrl?: string;
  chapters: EpubChapter[];
}

function stripHtml(html: string): string {
  return dedupeConsecutiveParagraphs(
    html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

function firstTag(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return m ? stripHtml(m[1]).trim() || undefined : undefined;
}

export async function parseEpub(file: File): Promise<EpubImportResult> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const mimetype = await zip.file("mimetype")?.async("string");
  if (!mimetype || !mimetype.includes("application/epub+zip")) {
    throw new Error("Arquivo inválido: não é um EPUB (mimetype ausente).");
  }

  const containerXml = await zip.file("META-INF/container.xml")?.async("string");
  const opfPath = containerXml?.match(/full-path="([^"]+)"/)?.[1];
  if (!opfPath || !zip.file(opfPath)) {
    throw new Error("EPUB malformado: pacote OPF não encontrado.");
  }
  const opf = await zip.file(opfPath)!.async("string");
  const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";

  const title = firstTag(opf, "dc:title");
  const author = firstTag(opf, "dc:creator");
  const synopsis = firstTag(opf, "dc:description");
  const language = firstTag(opf, "dc:language");

  // Manifesto: id -> href/media-type; spine: ordem de leitura.
  const manifest = new Map<string, { href: string; type: string; properties: string }>();
  for (const m of opf.matchAll(/<item\s+([^>]+)>/gi)) {
    const attrs = m[1];
    const id = attrs.match(/id="([^"]+)"/)?.[1];
    const href = attrs.match(/href="([^"]+)"/)?.[1];
    const type = attrs.match(/media-type="([^"]+)"/)?.[1] ?? "";
    const properties = attrs.match(/properties="([^"]+)"/)?.[1] ?? "";
    if (id && href) manifest.set(id, { href: decodeURIComponent(href), type, properties });
  }
  const spineIds = [...opf.matchAll(/<itemref\s+[^>]*idref="([^"]+)"/gi)].map(
    (m) => m[1],
  );

  // Capa: properties="cover-image" ou meta name="cover".
  let coverDataUrl: string | undefined;
  const coverItem =
    [...manifest.values()].find((i) => i.properties.includes("cover-image")) ??
    (() => {
      const coverId = opf.match(/<meta\s+name="cover"\s+content="([^"]+)"/i)?.[1];
      return coverId ? manifest.get(coverId) : undefined;
    })();
  if (coverItem) {
    const coverFile = zip.file(opfDir + coverItem.href);
    if (coverFile) {
      const base64 = await coverFile.async("base64");
      coverDataUrl = `data:${coverItem.type || "image/jpeg"};base64,${base64}`;
    }
  }

  const chapters: EpubChapter[] = [];
  let totalTextChars = 0;
  let imageCount = 0;
  for (const item of manifest.values()) {
    if (item.type.startsWith("image/")) imageCount++;
  }

  for (const id of spineIds) {
    const item = manifest.get(id);
    if (!item || !/x?html/i.test(item.type)) continue;
    const docFile = zip.file(opfDir + item.href);
    if (!docFile) continue;
    const html = await docFile.async("string");
    const heading =
      firstTag(html, "h1") ?? firstTag(html, "h2") ?? firstTag(html, "title");
    const text = stripHtml(html);
    if (text.length < 40) continue; // capa, sumário, páginas vazias
    totalTextChars += text.length;
    chapters.push({
      number: chapters.length + 1,
      title: heading && heading.length <= 90 ? heading : `Capítulo ${chapters.length + 1}`,
      text,
    });
  }

  if (chapters.length === 0) {
    // Fallback: qualquer HTML do arquivo, fora do spine.
    const htmlFiles = Object.values(zip.files)
      .filter((f) => !f.dir && /\.x?html?$/i.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const f of htmlFiles) {
      const html = await f.async("string");
      const text = stripHtml(html);
      if (text.length < 40) continue;
      const heading = firstTag(html, "h1") ?? firstTag(html, "h2") ?? firstTag(html, "title");
      chapters.push({
        number: chapters.length + 1,
        title: heading && heading.length <= 90 ? heading : `Capítulo ${chapters.length + 1}`,
        text,
      });
      totalTextChars += text.length;
    }
  }
  if (chapters.length === 0 || totalTextChars < 200) {
    // Mangá/manhwa/manhua: páginas em imagem, sem tradução.
    const pages: string[] = [];
    for (const id of spineIds) {
      const item = manifest.get(id);
      if (!item) continue;
      if (item.type.startsWith("image/")) {
        const f = zip.file(opfDir + item.href);
        if (f) pages.push(`data:${item.type};base64,${await f.async("base64")}`);
        continue;
      }
      if (!/x?html/i.test(item.type)) continue;
      const docFile = zip.file(opfDir + item.href);
      if (!docFile) continue;
      const html = await docFile.async("string");
      const docDir = item.href.includes("/")
        ? item.href.slice(0, item.href.lastIndexOf("/") + 1)
        : "";
      for (const m of html.matchAll(/<img[^>]+src="([^"]+)"/gi)) {
        const src = decodeURIComponent(m[1]).replace(/^\.\//, "");
        const parts = (docDir + src).split("/");
        const norm: string[] = [];
        for (const part of parts) {
          if (part === "..") norm.pop();
          else if (part && part !== ".") norm.push(part);
        }
        const path = norm.join("/");
        const imgItem = [...manifest.values()].find((i) => i.href === path);
        const f = zip.file(opfDir + path);
        if (f) {
          pages.push(
            `data:${imgItem?.type || "image/jpeg"};base64,${await f.async("base64")}`,
          );
        }
      }
    }
    if (pages.length === 0) {
      throw new Error(
        "Não encontrei capítulos nem páginas neste EPUB. Verifique o arquivo e tente outro.",
      );
    }
    return {
      title,
      author,
      synopsis,
      language,
      coverDataUrl: coverDataUrl ?? pages[0],
      chapters: [
        {
          number: 1,
          title: title ? `1 - ${title}` : "Capítulo 1",
          text: "",
          images: pages,
        },
      ],
    };
  }

  return { title, author, synopsis, language, coverDataUrl, chapters };
}

/** CBZ/ZIP por capítulo (mangá/manhwa/manhua): cada arquivo vira um capítulo. */
export async function parseCbzFiles(files: File[]): Promise<EpubImportResult> {
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const chapters: EpubChapter[] = [];
  let coverDataUrl: string | undefined;
  for (const file of sorted) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const entries = Object.values(zip.files)
      .filter(
        (f) =>
          !f.dir &&
          /\.(jpe?g|png|webp|gif|avif)$/i.test(f.name) &&
          !f.name.includes("__MACOSX"),
      )
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (entries.length === 0) continue;
    const pages: string[] = [];
    for (const entry of entries) {
      const ext = entry.name.split(".").pop()!.toLowerCase();
      const type =
        ext === "jpg" || ext === "jpeg"
          ? "image/jpeg"
          : ext === "png"
            ? "image/png"
            : ext === "webp"
              ? "image/webp"
              : ext === "gif"
                ? "image/gif"
                : "image/avif";
      pages.push(`data:${type};base64,${await entry.async("base64")}`);
    }
    coverDataUrl ??= pages[0];
    const numberMatch = file.name.match(/(\d+(?:\.\d+)?)/);
    const base = file.name.replace(/\.(cbz|zip)$/i, "");
    chapters.push({
      number: chapters.length + 1,
      title: numberMatch ? `${numberMatch[1]} - ${base}` : base,
      text: "",
      images: pages,
    });
  }
  if (chapters.length === 0) {
    throw new Error("Não encontrei páginas de imagem nesses arquivos CBZ/ZIP.");
  }
  const firstName = sorted[0].name.replace(/\.(cbz|zip)$/i, "");
  const titleGuess = firstName.replace(/[\s_-]*\d+(?:\.\d+)?\s*$/, "").trim();
  return { title: titleGuess || undefined, coverDataUrl, chapters };
}
