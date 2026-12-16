"use client";

import { dedupeConsecutiveParagraphs } from "@/lib/text";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  List,
  Search,
  Settings2,
  X,
} from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";
import { translateParagraphs } from "@/lib/browser-translate";
import { translatePageSpeech, type SpeechBlock } from "@/lib/speech-translate";
import type { ChapterImage } from "@/lib/types";

type Theme = "dark" | "light" | "sepia";

interface ReaderSettings {
  theme: Theme;
  fontSize: number;
  lineHeight: number;
  width: number;
  mode: "novel" | "manhwa";
  pageGap: number;
}

export interface ReaderChapterItem {
  number: number;
  title: string;
  is_translated: boolean;
}

function paragraphsEmpty(images: ChapterImage[], text: string) {
  return images.length > 0 && text.trim().length === 0;
}

/**
 * Substitui a fala no lugar: apaga só o texto original (retângulo
 * branco justo sobre as letras) e escreve a tradução no mesmo lugar,
 * com tamanho de letra parecido com o original.
 */
function SpeechBalloon({ block }: { block: SpeechBlock }) {
  const textRef = useRef<HTMLSpanElement>(null);
  const lineHeightCqw = (block.height * block.aspect) / Math.max(1, block.lines);
  const initialSize = Math.max(1.1, lineHeightCqw * 1.02);
  const [fontSize, setFontSize] = useState(initialSize);
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    let size = initialSize;
    el.style.fontSize = `${size}cqw`;
    let guard = 0;
    while (
      (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) &&
      size > 0.7 &&
      guard < 60
    ) {
      size -= 0.08;
      el.style.fontSize = `${size}cqw`;
      guard++;
    }
    // Se sobrou espaço (tradução mais curta), cresce até preencher o balão.
    guard = 0;
    while (size < initialSize * 1.4 && guard < 30) {
      const next = size + 0.08;
      el.style.fontSize = `${next}cqw`;
      if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
        el.style.fontSize = `${size}cqw`;
        break;
      }
      size = next;
      guard++;
    }
    setFontSize(size);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block]);
  const padX = block.width * 0.05 + 0.35;
  const padY = block.height * 0.16 + 0.15;
  return (
    <div
      className="absolute flex items-center justify-center text-center font-sans font-semibold"
      style={{
        left: `${Math.max(0, block.left - padX)}%`,
        top: `${Math.max(0, block.top - padY)}%`,
        width: `${Math.min(100, block.width + padX * 2)}%`,
        height: `${block.height + padY * 2}%`,
        background: "#ffffff",
        color: "#14141c",
        borderRadius: 4,
        padding: "0.2cqw 0.6cqw",
      }}
    >
      <span
        ref={textRef}
        className="block max-h-full overflow-hidden"
        style={{ fontSize: `${fontSize}cqw`, lineHeight: 1.12, textWrap: "balance" }}
      >
        {block.translated}
      </span>
    </div>
  );
}

/** Padrões do espaço aprovado: fonte 19, linha 1.75, largura 680. */
const DEFAULTS: ReaderSettings = { theme: "dark", fontSize: 19, lineHeight: 1.75, width: 680, mode: "novel", pageGap: 0 };

const THEMES: Record<Theme, { bg: string; text: string; bar: string; line: string }> = {
  dark: { bg: "#14141c", text: "#eceaf4", bar: "rgba(27,27,36,0.96)", line: "#2e2e3f" },
  light: { bg: "#faf8f2", text: "#26232e", bar: "rgba(250,248,242,0.96)", line: "#e3ddcf" },
  sepia: { bg: "#f1e6cf", text: "#433422", bar: "rgba(241,230,207,0.96)", line: "#ddcdaa" },
};

/**
 * Leitor tela cheia do espaço aprovado: sem header/barra do site, temas
 * escuro/claro/sépia, texto serif justificado, imagens embutidas com
 * legenda, barras que somem ao rolar para baixo, gestos nas bordas
 * (25% viram página, centro mostra/esconde), posição salva e restaurada,
 * folhas inferiores de ajustes e de capítulos com busca.
 */
export function Reader({
  novelId,
  chapterId,
  novelTitle,
  chapterNumber,
  chapterTitle,
  translatedText,
  originalText,
  originalLanguage,
  initialVersion,
  isTranslated,
  images,
  prevChapter,
  nextChapter,
  chapters,
}: {
  novelId: string;
  chapterId: string;
  novelTitle: string;
  chapterNumber: number;
  chapterTitle: string;
  translatedText: string | null;
  originalText: string;
  originalLanguage: string | null;
  initialVersion: "traduzido" | "original" | "navegador" | null;
  isTranslated: boolean;
  images: ChapterImage[];
  prevChapter: number | null;
  nextChapter: number | null;
  chapters: ReaderChapterItem[];
}) {
  const toast = useToast();
  const router = useRouter();
  const [settings, setSettings] = useState<ReaderSettings>(DEFAULTS);
  const [sheet, setSheet] = useState<"settings" | "chapters" | null>(null);
  const [chapterQuery, setChapterQuery] = useState("");
  const [progress, setProgress] = useState(0);
  const [barsVisible, setBarsVisible] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastScrollTop = useRef(0);
  const saveTimer = useRef<number | null>(null);
  const restored = useRef(false);
  const xpAwarded = useRef(false);

  // Versão de leitura: traduzido pelo Muse, texto original ou
  // traduzido pelo navegador (widget do Google Tradutor).
  const hasTranslation = Boolean(isTranslated && translatedText);
  const [version, setVersion] = useState<"traduzido" | "original" | "navegador">(
    initialVersion === "navegador"
      ? "navegador"
      : hasTranslation && initialVersion !== "original"
        ? "traduzido"
        : "original",
  );
  useEffect(() => {
    if (initialVersion) return;
    try {
      const saved = localStorage.getItem("tkn-reading-version");
      if (saved === "original" || saved === "navegador") {
        setVersion(saved);
      } else if (saved === "traduzido" && hasTranslation) {
        setVersion("traduzido");
      }
    } catch {
      /* ignora */
    }
  }, [hasTranslation, initialVersion]);
  const chooseVersion = useCallback(
    (next: "traduzido" | "original" | "navegador") => {
      setVersion(next);
      try {
        localStorage.setItem("tkn-reading-version", next);
      } catch {
        /* ignora */
      }
      router.replace(`/ler/${novelId}/${chapterNumber}?v=${next}`, { scroll: false });
    },
    [novelId, chapterNumber, router],
  );
  const text = version === "traduzido" && translatedText ? translatedText : originalText;
  const versionSuffix =
    version === "original" && hasTranslation
      ? "?v=original"
      : version === "navegador"
        ? "?v=navegador"
        : "";

  const isManhwa = settings.mode === "manhwa" || (paragraphsEmpty(images, text));
  const accent = isManhwa ? "#14b8a6" : "#8b5cf6";
  const baseParagraphs = useMemo(
    () => dedupeConsecutiveParagraphs(text).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
    [text],
  );
  // Modo "Pelo navegador": traduz os parágrafos originais automaticamente.
  const [browserParagraphs, setBrowserParagraphs] = useState<string[] | null>(null);
  const [browserTranslating, setBrowserTranslating] = useState(false);
  const [browserError, setBrowserError] = useState(false);
  const [browserRetry, setBrowserRetry] = useState(0);
  useEffect(() => {
    // Marca o idioma da página como o do capítulo: assim o navegador
    // que instalou o app (Chrome, Firefox…) oferece a tradução dele.
    const root = document.documentElement;
    const previousLang = root.lang;
    if (version === "navegador" || version === "original") {
      root.lang = originalLanguage ?? "en";
    } else {
      root.lang = "pt-BR";
    }
    return () => {
      root.lang = previousLang;
    };
  }, [version, originalLanguage]);

  useEffect(() => {
    if (version !== "navegador" || baseParagraphs.length === 0) {
      setBrowserParagraphs(null);
      setBrowserError(false);
      return;
    }
    let cancelled = false;
    setBrowserTranslating(true);
    setBrowserError(false);
    translateParagraphs(
      baseParagraphs,
      originalLanguage,
      `${novelId}-${chapterNumber}`,
      (partial) => {
        if (!cancelled) setBrowserParagraphs(partial);
      },
    )
      .catch(() => {
        if (!cancelled) setBrowserError(true);
      })
      .finally(() => {
        if (!cancelled) setBrowserTranslating(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, baseParagraphs, novelId, chapterNumber, browserRetry]);
  const paragraphs =
    version === "navegador" && browserParagraphs ? browserParagraphs : baseParagraphs;

  // Capítulo de imagens (manhwa/mangá): no modo navegador, lê as falas
  // de cada página (OCR no aparelho), traduz e desenha por cima do balão.
  const isImageChapter = paragraphsEmpty(images, originalText ?? "");
  const [speechByImage, setSpeechByImage] = useState<Record<string, SpeechBlock[]>>({});
  const [speechProgress, setSpeechProgress] = useState<{ done: number; total: number } | null>(null);
  const [speechError, setSpeechError] = useState(false);
  const [speechRetry, setSpeechRetry] = useState(0);
  const [showSpeech, setShowSpeech] = useState(true);
  useEffect(() => {
    if (version !== "navegador" || !isImageChapter) return;
    let cancelled = false;
    setSpeechError(false);
    setSpeechProgress({ done: 0, total: images.length });
    (async () => {
      let failures = 0;
      for (let i = 0; i < images.length; i++) {
        if (cancelled) return;
        const img = images[i];
        try {
          const blocks = await translatePageSpeech(
            img.image_url,
            originalLanguage,
            `${novelId}-${chapterNumber}-${img.id}`,
          );
          if (!cancelled) {
            setSpeechByImage((prev) => ({ ...prev, [img.id]: blocks }));
          }
        } catch {
          failures++;
        }
        if (!cancelled) setSpeechProgress({ done: i + 1, total: images.length });
      }
      if (!cancelled && failures === images.length) setSpeechError(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, isImageChapter, novelId, chapterNumber, speechRetry]);
  // No modo navegador, o título do capítulo também é traduzido.
  const [browserTitle, setBrowserTitle] = useState<string | null>(null);
  useEffect(() => {
    if (version !== "navegador" || !chapterTitle) {
      setBrowserTitle(null);
      return;
    }
    let cancelled = false;
    translateParagraphs([chapterTitle], originalLanguage, `${novelId}-${chapterNumber}-titulo`, (partial) => {
      if (!cancelled && partial[0]) setBrowserTitle(partial[0]);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, chapterTitle, novelId, chapterNumber]);
  const displayTitle =
    version === "navegador" && browserTitle ? browserTitle : chapterTitle;
  const imagesByParagraph = useMemo(() => {
    const map = new Map<number, ChapterImage[]>();
    for (const img of images) {
      const list = map.get(img.paragraph_index) ?? [];
      list.push(img);
      map.set(img.paragraph_index, list);
    }
    return map;
  }, [images]);

  const totalMinutes = useMemo(() => {
    const words = text.split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 200));
  }, [text]);
  const minutesLeft = Math.max(0, Math.ceil(totalMinutes * (1 - progress / 100)));

  useEffect(() => {
    try {
      const saved = localStorage.getItem("tkn-reader-settings");
      if (saved) {
        const parsed = { ...DEFAULTS, ...JSON.parse(saved) } as ReaderSettings;
        parsed.fontSize = Math.min(28, Math.max(15, parsed.fontSize));
        setSettings(parsed);
      }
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
      try {
        localStorage.setItem(`tkn-pos-${novelId}-${chapterNumber}`, String(pct));
      } catch {
        /* ignora */
      }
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
        // XP: capítulo lido pela primeira vez vale 10 XP.
        if (pct >= 50 && !xpAwarded.current) {
          xpAwarded.current = true;
          const { error } = await supabase.from("chapter_reads").insert({
            user_id: userData.user.id,
            novel_id: novelId,
            chapter_id: chapterId,
          });
          if (!error) {
            toast("+10 XP por ler este capítulo! Veja seu nível no perfil.", "success");
          }
        }
      }, 1500);
    },
    [novelId, chapterId, chapterNumber],
  );

  // Restaura a posição salva deste capítulo (uma vez, ao abrir).
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    try {
      const saved = Number(localStorage.getItem(`tkn-pos-${novelId}-${chapterNumber}`));
      const el = scrollRef.current;
      if (el && saved > 2 && saved < 98) {
        requestAnimationFrame(() => {
          const max = el.scrollHeight - el.clientHeight;
          el.scrollTop = (saved / 100) * max;
          lastScrollTop.current = el.scrollTop;
        });
      }
    } catch {
      /* ignora */
    }
  }, [novelId, chapterNumber]);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    const pct = max > 0 ? (el.scrollTop / max) * 100 : 100;
    setProgress(pct);
    saveHistory(pct);
    const delta = el.scrollTop - lastScrollTop.current;
    if (el.scrollTop < 80) setBarsVisible(true);
    else if (delta > 6) setBarsVisible(false);
    else if (delta < -6) setBarsVisible(true);
    lastScrollTop.current = el.scrollTop;
  }

  function onTap(e: React.MouseEvent) {
    if (sheet) return;
    const target = e.target as HTMLElement;
    if (target.closest("a,button,input,select,textarea")) return;
    if (window.getSelection()?.toString()) return;
    const ratio = e.clientX / window.innerWidth;
    if (ratio < 0.25) {
      if (prevChapter !== null) router.push(`/ler/${novelId}/${prevChapter}`);
    } else if (ratio > 0.75) {
      if (nextChapter !== null) router.push(`/ler/${novelId}/${nextChapter}`);
    } else {
      setBarsVisible((v) => !v);
    }
  }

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

  const theme = THEMES[settings.theme];
  const filteredChapters = chapters.filter((c) => {
    const q = chapterQuery.trim().toLowerCase();
    if (!q) return true;
    return String(c.number).includes(q) || c.title.toLowerCase().includes(q);
  });

  const segmented = <T extends string | number>(
    options: { label: string; value: T }[],
    current: T,
    onPick: (value: T) => void,
  ) => (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={String(option.value)}
          onClick={() => onPick(option.value)}
          aria-pressed={current === option.value}
          className="rounded-full border px-3 py-1.5 text-[13px] font-medium"
          style={
            current === option.value
              ? { background: "#8b5cf6", borderColor: "#8b5cf6", color: "#fff" }
              : { borderColor: theme.line, color: theme.text }
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className="fixed inset-0 flex flex-col"
      style={{ background: theme.bg, color: theme.text }}
    >
      {/* Barra superior */}
      <header
        className={`absolute inset-x-0 top-0 z-20 border-b backdrop-blur transition-transform duration-300 ${
          barsVisible ? "translate-y-0" : "-translate-y-full"
        }`}
        style={{ background: theme.bar, borderColor: theme.line }}
      >
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2 px-3">
          <Link
            href={`/obra/${novelId}`}
            aria-label="Voltar para a obra"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:opacity-70"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-serif text-[15px] font-bold leading-tight">
              {novelTitle}
            </p>
            <p className="truncate text-xs opacity-60">
              Capítulo {chapterNumber}
              {displayTitle ? ` — ${displayTitle}` : ""}
            </p>
          </div>
          <button
            onClick={bookmark}
            aria-label="Salvar marcador"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:opacity-70"
          >
            <Bookmark className="h-5 w-5" aria-hidden />
          </button>
          <button
            onClick={() => setSheet("chapters")}
            aria-label="Lista de capítulos"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:opacity-70"
          >
            <List className="h-5 w-5" aria-hidden />
          </button>
          <button
            onClick={() => setSheet("settings")}
            aria-label="Ajustes do leitor"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:opacity-70"
          >
            <Settings2 className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </header>

      {/* Texto */}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onClick={onTap}
        className="flex-1 overflow-y-auto px-4 pb-32 pt-20"
      >
        <div className="mx-auto" style={{ maxWidth: settings.width }}>
          <h1 className="font-serif text-2xl font-bold leading-tight">
            Capítulo {chapterNumber}
            {displayTitle ? (
              <span className="mt-1 block text-lg font-semibold opacity-75">
                {displayTitle}
              </span>
            ) : null}
          </h1>
          <div
            className="mt-4 flex rounded-full border p-1 font-sans text-sm font-semibold"
            style={{ borderColor: theme.line, background: theme.bar }}
            role="group"
            aria-label="Versão de leitura"
          >
            {hasTranslation && (
              <button
                onClick={() => chooseVersion("traduzido")}
                aria-pressed={version === "traduzido"}
                className="flex-1 rounded-full px-3 py-2 transition"
                style={
                  version === "traduzido"
                    ? { background: accent, color: "#fff" }
                    : { color: theme.text, opacity: 0.7 }
                }
              >
                Traduzido pelo Muse
              </button>
            )}
            <button
              onClick={() => chooseVersion("original")}
              aria-pressed={version === "original"}
              className="flex-1 rounded-full px-3 py-2 transition"
              style={
                version === "original"
                  ? { background: accent, color: "#fff" }
                  : { color: theme.text, opacity: 0.7 }
              }
            >
              Original
            </button>
            <button
              onClick={() => chooseVersion("navegador")}
              aria-pressed={version === "navegador"}
              className="flex-1 rounded-full px-3 py-2 transition"
              style={
                version === "navegador"
                  ? { background: accent, color: "#fff" }
                  : { color: theme.text, opacity: 0.7 }
              }
            >
              Pelo navegador
            </button>
          </div>
          {hasTranslation && version === "original" && (
            <p
              className="mt-4 rounded-xl border px-4 py-3 text-sm"
              style={{ borderColor: theme.line, background: theme.bar }}
            >
              Você está lendo o texto original. Para ler em português, toque
              em “Traduzido pelo Muse” acima.
            </p>
          )}
          {version === "navegador" && (
            <div
              className="mt-4 rounded-xl border px-4 py-3 text-sm"
              style={{ borderColor: theme.line, background: theme.bar }}
            >
              {isImageChapter ? (
                <>
                  <p>
                    Tradução pelo navegador:{" "}
                    {speechError
                      ? "não consegui ler as falas das páginas agora."
                      : speechProgress && speechProgress.done < speechProgress.total
                        ? `lendo e traduzindo as falas das páginas… (${speechProgress.done} de ${speechProgress.total})`
                        : "as falas foram traduzidas pelo seu navegador e escritas por cima dos balões."}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {speechError ? (
                      <button
                        type="button"
                        onClick={() => setSpeechRetry((n) => n + 1)}
                        className="rounded-full px-4 py-2 text-sm font-semibold text-white"
                        style={{ background: accent }}
                      >
                        Tentar traduzir de novo
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowSpeech((v) => !v)}
                        className="rounded-full px-4 py-2 text-sm font-semibold text-white"
                        style={{ background: accent }}
                      >
                        {showSpeech ? "Esconder tradução das falas" : "Mostrar tradução das falas"}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p>
                    Tradução pelo navegador:{" "}
                    {browserTranslating
                      ? "traduzindo este capítulo para português…"
                      : browserError
                        ? "o tradutor não respondeu agora."
                        : "este capítulo foi traduzido automaticamente pelo navegador. A tradução do Muse, quando aprovada, é mais fiel ao original."}
                  </p>
                  {browserError && !browserTranslating && (
                    <button
                      type="button"
                      onClick={() => setBrowserRetry((n) => n + 1)}
                      className="mt-2 rounded-full px-4 py-2 text-sm font-semibold text-white"
                      style={{ background: accent }}
                    >
                      Tentar traduzir de novo
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {!isTranslated && version !== "navegador" && (
            <p
              className="mt-4 rounded-xl border px-4 py-3 text-sm"
              style={{ borderColor: "rgba(245,158,11,0.5)", background: "rgba(245,158,11,0.1)" }}
            >
              Este capítulo está no idioma original. Para ler em português
              agora, toque em “Pelo navegador” acima. A tradução feita pelo
              Muse é publicada aqui depois da aprovação do admin.
            </p>
          )}

          <article
            lang={version === "traduzido" ? "pt-BR" : (originalLanguage ?? "en")}
            className="mt-6 text-justify font-serif"
            style={{ fontSize: settings.fontSize, lineHeight: settings.lineHeight }}
          >
            {paragraphs.length === 0 &&
              images.map((img) => (
                <div
                  key={img.id}
                  className="relative w-full"
                  style={{ marginBottom: settings.pageGap, containerType: "inline-size" }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.image_url}
                    alt="Página do capítulo"
                    loading="lazy"
                    className="block w-full"
                  />
                  {version === "navegador" &&
                    showSpeech &&
                    (speechByImage[img.id] ?? []).map((block, bi) => (
                      <SpeechBalloon key={bi} block={block} />
                    ))}
                </div>
              ))}
            {paragraphs.map((paragraph, i) => (
              <div key={i}>
                {paragraph ? (
                  <p className="mb-5 whitespace-pre-line">{paragraph}</p>
                ) : null}
                {(imagesByParagraph.get(i) ?? []).map((img) => (
                  <figure key={img.id} className="my-6">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.image_url}
                      alt="Página do capítulo"
                      loading="lazy"
                      className="w-full rounded-2xl"
                    />
                  </figure>
                ))}
              </div>
            ))}
          </article>

          <nav className="mt-10 flex gap-3 font-sans">
            {prevChapter !== null ? (
              <Link
                href={`/ler/${novelId}/${prevChapter}${versionSuffix}`}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl border px-4 py-3 text-sm font-semibold"
                style={{ borderColor: theme.line }}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden /> Anterior
              </Link>
            ) : (
              <span
                className="flex flex-1 items-center justify-center gap-1 rounded-xl border px-4 py-3 text-sm font-semibold opacity-35"
                style={{ borderColor: theme.line }}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden /> Anterior
              </span>
            )}
            {nextChapter !== null ? (
              <Link
                href={`/ler/${novelId}/${nextChapter}${versionSuffix}`}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white"
              >
                Próximo <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            ) : (
              <span className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-white opacity-35">
                Próximo <ChevronRight className="h-4 w-4" aria-hidden />
              </span>
            )}
          </nav>
        </div>
      </div>

      {/* Barra inferior com fio de progresso */}
      <footer
        className={`absolute inset-x-0 bottom-0 z-20 border-t backdrop-blur transition-transform duration-300 ${
          barsVisible ? "translate-y-0" : "translate-y-full"
        }`}
        style={{ background: theme.bar, borderColor: theme.line }}
      >
        <div className="h-[3px] w-full" style={{ background: theme.line }}>
          <div className="h-full transition-[width]" style={{ width: `${progress}%`, background: accent }} />
        </div>
        <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 pb-[env(safe-area-inset-bottom)]">
          {prevChapter !== null ? (
            <Link
              href={`/ler/${novelId}/${prevChapter}${versionSuffix}`}
              className="flex items-center gap-1 rounded-xl px-3 py-3 text-sm font-semibold hover:opacity-70"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden /> Anterior
            </Link>
          ) : (
            <span className="flex items-center gap-1 px-3 py-3 text-sm font-semibold opacity-35">
              <ChevronLeft className="h-4 w-4" aria-hidden /> Anterior
            </span>
          )}
          <button
            onClick={() => setSheet("chapters")}
            className="min-w-0 flex-1 truncate py-3 text-center text-[13px] opacity-80"
          >
            Cap. {chapterNumber} de {chapters.length} · {Math.round(progress)}% · ~
            {minutesLeft} min restantes
          </button>
          {nextChapter !== null ? (
            <Link
              href={`/ler/${novelId}/${nextChapter}${versionSuffix}`}
              className="flex items-center gap-1 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-semibold text-white"
            >
              Próximo <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          ) : (
            <span className="flex items-center gap-1 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-semibold text-white opacity-35">
              Próximo <ChevronRight className="h-4 w-4" aria-hidden />
            </span>
          )}
        </div>
      </footer>

      {/* Folhas inferiores */}
      {sheet && (
        <div className="absolute inset-0 z-30 flex items-end bg-black/50" onClick={() => setSheet(null)}>
          <div
            className="max-h-[78vh] w-full overflow-y-auto rounded-t-3xl border-t p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            style={{ background: theme.bg, borderColor: theme.line, color: theme.text }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={sheet === "settings" ? "Ajustes do leitor" : "Capítulos"}
          >
            <div className="mx-auto max-w-3xl">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-serif text-lg font-bold">
                  {sheet === "settings" ? "Ajustes do leitor" : "Capítulos"}
                </h2>
                <button
                  onClick={() => setSheet(null)}
                  aria-label="Fechar"
                  className="flex h-9 w-9 items-center justify-center rounded-full hover:opacity-70"
                >
                  <X className="h-5 w-5" aria-hidden />
                </button>
              </div>

              {sheet === "settings" ? (
                <div className="space-y-5 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="opacity-70">Modo do leitor</span>
                    {segmented<"novel" | "manhwa">(
                      [
                        { label: "Novel (roxo)", value: "novel" },
                        { label: "Manhwa (verde)", value: "manhwa" },
                      ],
                      settings.mode,
                      (mode) => update({ mode }),
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="opacity-70">Espaço entre páginas</span>
                    {segmented<number>(
                      [
                        { label: "Colado", value: 0 },
                        { label: "Pouco", value: 8 },
                        { label: "Muito", value: 20 },
                      ],
                      settings.pageGap,
                      (pageGap) => update({ pageGap }),
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="opacity-70">Tema</span>
                    {segmented<Theme>(
                      [
                        { label: "Escuro", value: "dark" },
                        { label: "Claro", value: "light" },
                        { label: "Sépia", value: "sepia" },
                      ],
                      settings.theme,
                      (themeValue) => update({ theme: themeValue }),
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="opacity-70">Fonte</span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          update({ fontSize: Math.max(15, settings.fontSize - 1) })
                        }
                        aria-label="Diminuir fonte"
                        className="h-10 w-10 rounded-full border text-sm font-bold"
                        style={{ borderColor: theme.line }}
                      >
                        A−
                      </button>
                      <span className="w-12 text-center font-medium">
                        {settings.fontSize}px
                      </span>
                      <button
                        onClick={() =>
                          update({ fontSize: Math.min(28, settings.fontSize + 1) })
                        }
                        aria-label="Aumentar fonte"
                        className="h-10 w-10 rounded-full border text-base font-bold"
                        style={{ borderColor: theme.line }}
                      >
                        A+
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="opacity-70">Espaçamento</span>
                    {segmented<number>(
                      [
                        { label: "Compacto", value: 1.55 },
                        { label: "Normal", value: 1.75 },
                        { label: "Amplo", value: 2 },
                      ],
                      settings.lineHeight,
                      (lineHeight) => update({ lineHeight }),
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="opacity-70">Largura</span>
                    {segmented<number>(
                      [
                        { label: "Estreita", value: 560 },
                        { label: "Normal", value: 680 },
                        { label: "Larga", value: 820 },
                      ],
                      settings.width,
                      (width) => update({ width }),
                    )}
                  </div>
                </div>
              ) : (
                <div>
                  <div className="relative mb-3">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50"
                      aria-hidden
                    />
                    <input
                      value={chapterQuery}
                      onChange={(e) => setChapterQuery(e.target.value)}
                      placeholder="Buscar capítulo…"
                      aria-label="Buscar capítulo"
                      className="w-full rounded-xl border bg-transparent py-2.5 pl-9 pr-3 text-sm outline-none"
                      style={{ borderColor: theme.line, color: theme.text }}
                    />
                  </div>
                  <ol className="divide-y" style={{ borderColor: theme.line }}>
                    {filteredChapters.map((c) => (
                      <li key={c.number} style={{ borderColor: theme.line }}>
                        <Link
                          href={`/ler/${novelId}/${c.number}${versionSuffix}`}
                          onClick={() => setSheet(null)}
                          className={`flex items-center justify-between gap-3 py-3 text-sm ${
                            c.number === chapterNumber ? "font-bold text-accent" : ""
                          }`}
                        >
                          <span className="min-w-0 truncate">
                            <span className="mr-2 opacity-50">{c.number}</span>
                            {c.title}
                          </span>
                          <span className="shrink-0 text-[11px] opacity-60">
                            {c.is_translated ? "Traduzido" : "Original"}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {filteredChapters.length === 0 && (
                      <li className="py-4 text-sm opacity-60">
                        Nenhum capítulo encontrado.
                      </li>
                    )}
                  </ol>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
