"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Languages, RefreshCw } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

export interface ChapterListItem {
  id: string;
  number: number;
  title: string;
  is_translated: boolean;
}

/** Lista de capítulos da obra: 40 de início e "Mostrar todos". */
export function ChapterList({
  novelId,
  chapters,
}: {
  novelId: string;
  chapters: ChapterListItem[];
}) {
  const toast = useToast();
  const [showAll, setShowAll] = useState(false);
  const [translatingId, setTranslatingId] = useState<string | null>(null);

  // Traduzir um capítulo específico (o botão da obra traduz todos).
  // Em capítulo já traduzido, o botão é "Retraduzir": refaz do
  // original e a tradução atual fica no ar até a nova ficar pronta.
  async function translateOne(chapter: ChapterListItem, retranslate = false) {
    if (
      retranslate &&
      !window.confirm(
        `Retraduzir o capítulo ${chapter.number}? A tradução atual continua no ar até a nova ficar pronta.`,
      )
    ) {
      return;
    }
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      toast("Entre na sua conta e cadastre sua chave para traduzir.", "error");
      return;
    }
    setTranslatingId(chapter.id);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({
          novelId,
          chapterIds: [chapter.id],
          ...(retranslate ? { retranslate: true } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao enfileirar a tradução.");
      toast(
        json.queued > 0
          ? retranslate
            ? `Capítulo ${chapter.number} na fila para retraduzir.`
            : `Capítulo ${chapter.number} na fila.`
          : json.alreadyQueued > 0
            ? `Capítulo ${chapter.number} já está na fila.`
            : "Nada para traduzir neste capítulo.",
        "success",
      );
      if (json.translatorWoken === false && json.translatorWakeReason) {
        toast(`Tradutor não acordou na hora. Motivo: ${json.translatorWakeReason}`, "error");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao traduzir.", "error");
    } finally {
      setTranslatingId(null);
    }
  }
  const visible = showAll ? chapters : chapters.slice(0, 40);
  return (
    <>
      <ol className="panel divide-y divide-line/70 overflow-hidden">
        {visible.map((chapter) => (
          <li key={chapter.id} className="flex items-center gap-2 pr-3 hover:bg-surface2">
            <Link
              href={`/ler/${novelId}/${chapter.number}`}
              className="flex min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 text-sm"
            >
              <span className="min-w-0 truncate">
                <span className="mr-2 text-dim">{chapter.number}</span>
                <span className="font-medium">{chapter.title}</span>
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  chapter.is_translated
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-surface2 text-dim"
                }`}
              >
                {chapter.is_translated ? "Traduzido" : "Original"}
              </span>
            </Link>
            {!chapter.is_translated && (
              <button
                onClick={() => translateOne(chapter)}
                disabled={translatingId === chapter.id}
                className="flex shrink-0 items-center gap-1 rounded-full border border-accent/50 px-2.5 py-1 text-[11px] font-semibold text-accent disabled:opacity-50"
                aria-label={`Traduzir capítulo ${chapter.number}`}
              >
                <Languages className="h-3.5 w-3.5" aria-hidden />
                {translatingId === chapter.id ? "Enfileirando…" : "Traduzir"}
              </button>
            )}
            {chapter.is_translated && (
              <button
                onClick={() => translateOne(chapter, true)}
                disabled={translatingId === chapter.id}
                className="flex shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[11px] font-semibold text-dim disabled:opacity-50"
                aria-label={`Retraduzir capítulo ${chapter.number}`}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                {translatingId === chapter.id ? "Enfileirando…" : "Retraduzir"}
              </button>
            )}
          </li>
        ))}
      </ol>
      {!showAll && chapters.length > 40 && (
        <button onClick={() => setShowAll(true)} className="btn-ghost mt-3 w-full">
          <ChevronDown className="h-4 w-4" aria-hidden />
          Mostrar todos os {chapters.length} capítulos
        </button>
      )}
    </>
  );
}
