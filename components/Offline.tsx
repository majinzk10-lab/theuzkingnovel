"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useToast } from "./Toasts";

export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}

const CACHE_NAME = "theuzkingnovel-v1";

/** Extrai URLs de imagens e arquivos do site de um HTML para cachear junto. */
function assetUrls(html: string): string[] {
  const urls = new Set<string>();
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = m[1].replace(/&amp;/g, "&");
    if (
      url.startsWith("/_next/static/") ||
      url.includes("/storage/v1/object/") ||
      /\.(?:jpg|jpeg|png|webp|css|js)(?:\?|$)/i.test(url)
    ) {
      urls.add(url);
    }
  }
  // URLs de imagens dentro do payload RSC (JSON escapado).
  for (const m of html.matchAll(/https:\\?\/\\?\/[^\s"'\\]+\.(?:jpg|jpeg|png|webp)[^\s"'\\]*/gi)) {
    urls.add(m[0].replace(/\\\//g, "/").replace(/&amp;/g, "&"));
  }
  return [...urls];
}

async function cacheUrl(
  cache: Cache,
  url: string,
): Promise<{ ok: boolean; html: string | null }> {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return { ok: false, html: null };
    const copy = res.clone();
    await cache.put(url, copy);
    const html = res.headers.get("content-type")?.includes("text/html")
      ? await res.text()
      : null;
    return { ok: true, html };
  } catch {
    return { ok: false, html: null };
  }
}

/** Baixa a página da obra e os capítulos (com imagens) para ler offline. */
export function DownloadOffline({
  novelId,
  chapterNumbers,
}: {
  novelId: string;
  chapterNumbers: number[];
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");

  async function download() {
    if (!("caches" in window)) {
      toast("Este navegador não suporta download offline.", "error");
      return;
    }
    setBusy(true);
    try {
      const cache = await caches.open(CACHE_NAME);
      const pages = [
        `/obra/${novelId}`,
        ...chapterNumbers.map((n) => `/ler/${novelId}/${n}`),
      ];
      let okChapters = 0;
      const assets = new Set<string>();
      for (let i = 0; i < pages.length; i++) {
        setProgress(
          i === 0
            ? "Baixando a obra…"
            : `Baixando capítulo ${i} de ${chapterNumbers.length}…`,
        );
        const { ok, html } = await cacheUrl(cache, pages[i]);
        if (ok && i > 0) okChapters++;
        if (html) {
          for (const asset of assetUrls(html)) assets.add(asset);
        }
      }
      setProgress("Baixando imagens…");
      let okAssets = 0;
      for (const asset of assets) {
        if ((await cacheUrl(cache, asset)).ok) okAssets++;
      }
      toast(
        okChapters > 0
          ? `Baixado para offline: ${okChapters} capítulo(s)${okAssets ? ` e ${okAssets} imagem(ns)` : ""}. Sem internet, abra pelo app/site instalado.`
          : "Não consegui baixar agora. Tente de novo com internet.",
        okChapters > 0 ? "success" : "error",
      );
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  return (
    <button type="button" onClick={download} disabled={busy} className="btn-ghost">
      <Download className="h-4 w-4" aria-hidden />
      {busy ? progress || "Baixando…" : "Baixar offline"}
    </button>
  );
}
