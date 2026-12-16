"use client";

import { useEffect } from "react";

/**
 * Tradução feita pelo próprio navegador (Google Tradutor embutido):
 * ao entrar neste modo, o capítulo é traduzido automaticamente para
 * português pelo tradutor do navegador, sem sair da página.
 */
export function BrowserTranslate({ sourceLanguage }: { sourceLanguage?: string | null }) {
  useEffect(() => {
    const src =
      sourceLanguage && sourceLanguage !== "pt" && sourceLanguage !== "pt-BR"
        ? sourceLanguage
        : "auto";
    const w = window as unknown as {
      google?: { translate?: { TranslateElement: new (opts: unknown, id: string) => void } };
      googleTranslateElementInit?: () => void;
    };

    const init = () => {
      if (!w.google?.translate) return;
      const el = document.getElementById("tkn-google-translate");
      if (!el || el.childElementCount > 0) return;
      new w.google.translate.TranslateElement(
        { pageLanguage: src, includedLanguages: "pt", autoDisplay: false },
        "tkn-google-translate",
      );
    };
    w.googleTranslateElementInit = init;

    // Faz o tradutor do navegador já traduzir para português ao carregar.
    const desired = src === "auto" ? "/auto/pt" : `/${src}/pt`;
    const current = document.cookie.match(/googtrans=([^;]+)/)?.[1];
    if (current !== desired) {
      document.cookie = `googtrans=${desired};path=/;max-age=${60 * 60 * 24 * 30}`;
      const guardKey = `tkn-gt-reloaded-${location.pathname}`;
      if (!sessionStorage.getItem(guardKey)) {
        sessionStorage.setItem(guardKey, "1");
        location.reload();
        return;
      }
    }

    if (w.google?.translate) {
      init();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="translate_a/element.js"]',
    );
    if (existing) {
      existing.addEventListener("load", init);
      return;
    }
    const script = document.createElement("script");
    script.src =
      "https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit";
    script.async = true;
    document.body.appendChild(script);
  }, [sourceLanguage]);

  return (
    <div className="notranslate">
      <div id="tkn-google-translate" />
    </div>
  );
}
