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

/** Baixa a página da obra e os capítulos para ler offline (cache do PWA). */
export function DownloadOffline({
  novelId,
  chapterNumbers,
}: {
  novelId: string;
  chapterNumbers: number[];
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const cache = await caches.open("theuzkingnovel-v1");
      const urls = [
        `/obra/${novelId}`,
        ...chapterNumbers.map((n) => `/ler/${novelId}/${n}`),
      ];
      let ok = 0;
      for (const url of urls) {
        try {
          await cache.add(url);
          ok++;
        } catch {
          /* capítulo indisponível é pulado */
        }
      }
      toast(
        ok > 1
          ? `Baixado para offline: ${ok - 1} capítulo(s). Sem internet, abra pelo app/site instalado.`
          : "Não consegui baixar agora. Tente de novo com internet.",
        ok > 1 ? "success" : "error",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={download} disabled={busy} className="btn-ghost">
      <Download className="h-4 w-4" aria-hidden />
      {busy ? "Baixando…" : "Baixar offline"}
    </button>
  );
}
