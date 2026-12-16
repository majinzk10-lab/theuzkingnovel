"use client";

import { useEffect } from "react";

/**
 * Tradutor do navegador dentro da página (widget do Google Tradutor):
 * traduz o texto original para português sem sair do capítulo.
 */
export function BrowserTranslate({ sourceLanguage }: { sourceLanguage?: string | null }) {
  useEffect(() => {
    const w = window as unknown as {
      google?: { translate?: { TranslateElement: new (opts: unknown, id: string) => void } };
      __tknTranslateInit?: () => void;
    };
    const init = () => {
      if (!w.google?.translate) return;
      const el = document.getElementById("tkn-google-translate");
      if (!el || el.childElementCount > 0) return;
      new w.google.translate.TranslateElement(
        {
          pageLanguage: sourceLanguage && sourceLanguage !== "pt" ? sourceLanguage : "auto",
          includedLanguages: "pt",
          autoDisplay: false,
        },
        "tkn-google-translate",
      );
    };
    w.__tknTranslateInit = init;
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
      "https://translate.google.com/translate_a/element.js?cb=__tknTranslateInit";
    script.async = true;
    document.body.appendChild(script);
  }, [sourceLanguage]);

  return (
    <div className="notranslate">
      <div id="tkn-google-translate" />
    </div>
  );
}
