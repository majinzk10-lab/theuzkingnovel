"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";
import type { ChapterImage } from "@/lib/types";

type Theme = "dark" | "light" | "sepia";

interface ReaderSettings {
  theme: Theme;
  fontSize: number;
  lineHeight: number;
  width: number;
}

const DEFAULTS: ReaderSettings = { theme: "dark", fontSize: 18, lineHeight: 1.8, width: 720 };

const THEMES: Record<Theme, string> = {
  dark: "bg-graphite-950 text-gray-100",
  light: "bg-[#fafafa] text-gray-900",
  sepia: "bg-[#f4ecd8] text-[#433422]",
};

export function Reader({
  novelId,
  chapterId,
  novelTitle,
  chapterNumber,
  chapterTitle,
  text,
  isTranslated,
  images,
  prevChapter,
  nextChapter,
}: {
  novelId: string;
  chapterId: string;
  novelTitle: string;
  chapterNumber: number;
  chapterTitle: string;
  text: string;
  isTranslated: boolean;
  images: ChapterImage[];
  prevChapter: number | null;
  nextChapter: number | null;
}) {
  const toast = useToast();
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULTS);
  const [showSettings, setShowSettings] = useState(false);
  const [progress, setProgress] = useState(0);
  const saveTimer = useRef<number | null>(null);

  const paragraphs = useMemo(
    () => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
    [text],
  );
  const imagesByParagraph = useMemo(() => {
    const map = new Map<number, ChapterImage[]>();
    for (const img of images) {
      const list = map.get(img.paragraph_index) ?? [];
      list.push(img);
      map.set(img.paragraph_index, list);
    }
    return map;
  }, [images]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tkn-reader-settings");
      if (saved) setSettings({ ...DEFAULTS, ...JSON.parse(saved) });
    } catch {
      /* ignora */
    }
  }, []);

  const update = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem("tkn-reader-settings", JSON.stringify(next));
      } catch {
        /* ignora */
      }
      return next;
    });
  }, []);

  const saveHistory = useCallback(
    (pct: number) => {
      const supabase = getBrowserSupabase();
      if (!supabase) return;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(async () => {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;
        await supabase.from("reading_history").upsert(
          {
            user_id: userData.user.id,
            novel_id: novelId,
            chapter_id: chapterId,
            position: Math.round(pct),
            progress: Math.round(pct),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,novel_id" },
        );
      }, 1500);
    },
    [novelId, chapterId],
  );

  useEffect(() => {
    function onScroll() {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 100;
      setProgress(pct);
      saveHistory(pct);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [saveHistory]);

  async function bookmark() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast("Entre na sua conta para usar marcadores.", "error");
      return;
    }
    const { error } = await supabase.from("bookmarks").insert({
      user_id: userData.user.id,
      novel_id: novelId,
      chapter_id: chapterId,
      note: chapterTitle,
    });
    toast(error ? error.message : "Marcador salvo.", error ? "error" : "success");
  }

  const navButton =
    "flex-1 rounded-xl border border-current/20 px-4 py-3 text-center font-semibold disabled:opacity-35";

  return (
    <div className={`-mx-3 -mt-4 min-h-screen px-3 pb-28 pt-4 ${THEMES[settings.theme]}`}>
      <div className="mx-auto" style={{ maxWidth: settings.width }}>
        <div className="flex items-center justify-between gap-2 text-sm">
          <Link href={`/obra/${novelId}`} className="truncate opacity-70 hover:opacity-100">
            ← {novelTitle}
          </Link>
          <div className="flex shrink-0 gap-2">
            <button onClick={bookmark} className="rounded-full border border-current/25 px-3 py-1.5">
              Marcador
            </button>
            <button
              onClick={() => setShowSettings((v) => !v)}
              className="rounded-full border border-current/25 px-3 py-1.5"
              aria-expanded={showSettings}
            >
              Aa
            </button>
          </div>
        </div>

        <div className="mt-3 h-1 rounded bg-current/10">
          <div className="h-full rounded bg-royal-purple" style={{ width: `${progress}%` }} />
        </div>

        {showSettings && (
          <div className="mt-4 rounded-2xl border border-current/15 p-4 space-y-4 text-sm">
            <div className="flex items-center gap-2">
              <span className="w-24 opacity-70">Tema</span>
              {(["dark", "light", "sepia"] as Theme[]).map((t) => (
                <button
                  key={t}
                  onClick={() => update({ theme: t })}
                  className={`rounded-full px-3 py-1.5 border ${
                    settings.theme === t ? "border-royal-purple font-bold" : "border-current/25"
                  }`}
                >
                  {t === "dark" ? "Escuro" : t === "light" ? "Claro" : "Sépia"}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-3">
              <span className="w-24 opacity-70">Fonte</span>
              <button onClick={() => update({ fontSize: Math.max(14, settings.fontSize - 1) })} className="rounded-full border border-current/25 w-9 h-9">A−</button>
              <span className="w-10 text-center">{settings.fontSize}px</span>
              <button onClick={() => update({ fontSize: Math.min(28, settings.fontSize + 1) })} className="rounded-full border border-current/25 w-9 h-9">A+</button>
            </label>
            <label className="flex items-center gap-3">
              <span className="w-24 opacity-70">Espaçamento</span>
              <input
                type="range" min={1.4} max={2.4} step={0.1}
                value={settings.lineHeight}
                onChange={(e) => update({ lineHeight: Number(e.target.value) })}
                className="flex-1"
              />
            </label>
            <label className="flex items-center gap-3">
              <span className="w-24 opacity-70">Largura</span>
              <input
                type="range" min={520} max={900} step={20}
                value={settings.width}
                onChange={(e) => update({ width: Number(e.target.value) })}
                className="flex-1"
              />
            </label>
          </div>
        )}

        <h1 className="mt-6 text-2xl font-black leading-tight">
          Capítulo {chapterNumber}
          {chapterTitle ? <span className="block text-lg font-bold opacity-80 mt-1">{chapterTitle}</span> : null}
        </h1>
        {!isTranslated && (
          <p className="mt-3 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm">
            Este capítulo ainda está no idioma original. Use “Traduzir tudo em
            segundo plano” na página da obra, com sua chave NVIDIA.
          </p>
        )}

        <article
          className="mt-6 font-serif"
          style={{ fontSize: settings.fontSize, lineHeight: settings.lineHeight }}
        >
          {paragraphs.map((paragraph, i) => (
            <div key={i}>
              <p className="mb-5 whitespace-pre-line">{paragraph}</p>
              {(imagesByParagraph.get(i) ?? []).map((img) => (
                <figure key={img.id} className="my-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.image_url}
                    alt="Ilustração gerada por IA para esta cena"
                    loading="lazy"
                    className="w-full rounded-2xl"
                  />
                </figure>
              ))}
            </div>
          ))}
        </article>

        <nav className="mt-10 flex gap-3">
          {prevChapter !== null ? (
            <Link href={`/ler/${novelId}/${prevChapter}`} className={navButton}>
              ← Anterior
            </Link>
          ) : (
            <span className={`${navButton} opacity-35`}>← Anterior</span>
          )}
          <Link href={`/obra/${novelId}`} className={navButton}>
            Capítulos
          </Link>
          {nextChapter !== null ? (
            <Link href={`/ler/${novelId}/${nextChapter}`} className={navButton}>
              Próximo →
            </Link>
          ) : (
            <span className={`${navButton} opacity-35`}>Próximo →</span>
          )}
        </nav>
      </div>
    </div>
  );
}
