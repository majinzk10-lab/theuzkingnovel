"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";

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
  const [showAll, setShowAll] = useState(false);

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
