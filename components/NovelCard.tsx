"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, Lock, Star } from "lucide-react";
import type { Novel } from "@/lib/types";
import type { NovelStats } from "@/lib/data";

/**
 * Capa 2:3 do espaço aprovado. Sem capa: degradê com gênero no topo,
 * título serif e autor. +18 fica borrado com véu "Confirme 18+ para ver"
 * até a idade ser confirmada na sessão.
 */
export function NovelCover({
  novel,
  className = "",
}: {
  novel: Pick<Novel, "title" | "author" | "cover_url" | "genres" | "is_adult">;
  className?: string;
}) {
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  useEffect(() => {
    const check = () =>
      setAgeConfirmed(localStorage.getItem("tkn-age-confirmed") === "1");
    check();
    window.addEventListener("tkn-age-confirmed", check);
    return () => window.removeEventListener("tkn-age-confirmed", check);
  }, []);
  const veiled = novel.is_adult && !ageConfirmed;
  return (
    <div
      className={`relative aspect-[2/3] overflow-hidden rounded-xl bg-surface2 ${className}`}
    >
      {novel.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={novel.cover_url}
          alt={`Capa de ${novel.title}`}
          loading="lazy"
          className={`h-full w-full object-cover ${veiled ? "scale-110 blur-md" : ""}`}
        />
      ) : (
        <div
          className={`flex h-full w-full flex-col bg-gradient-to-br from-accent/30 via-surface2 to-primary/40 p-2.5 ${
            veiled ? "blur-[3px]" : ""
          }`}
        >
          {novel.genres?.[0] && (
            <span className="text-[10px] font-bold uppercase tracking-wide text-accent">
              {novel.genres[0]}
            </span>
          )}
          <span className="mt-auto font-serif text-sm font-bold leading-snug text-ink">
            {novel.title}
          </span>
          {novel.author && (
            <span className="mt-1 truncate text-[11px] text-dim">{novel.author}</span>
          )}
        </div>
      )}
      {novel.is_adult && (
        <span className="absolute right-1.5 top-1.5 rounded bg-red-500 px-1.5 py-0.5 text-[10px] font-black text-white">
          +18
        </span>
      )}
      {veiled && (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-base/45 px-2 text-center">
          <Lock className="h-4 w-4 text-white" aria-hidden />
          <span className="text-[11px] font-semibold leading-tight text-white">
            Confirme 18+ para ver
          </span>
        </span>
      )}
    </div>
  );
}

/** Card compacto: título 2 linhas + selo, autor e métricas reais. */
export function NovelCard({
  novel,
  stats,
}: {
  novel: Novel;
  stats?: NovelStats;
}) {
  return (
    <Link href={`/obra/${novel.id}`} className="group block">
      <NovelCover novel={novel} className="ring-1 ring-line transition group-hover:ring-primary/60" />
      <h3 className="mt-2 line-clamp-2 flex items-start gap-1.5 text-[13px] font-semibold leading-snug text-ink">
        <span className="line-clamp-2">{novel.title}</span>
        {novel.is_adult && (
          <span className="mt-0.5 shrink-0 rounded bg-red-500 px-1 py-px text-[9px] font-black text-white">
            +18
          </span>
        )}
      </h3>
      {novel.author && (
        <p className="mt-0.5 truncate text-xs text-dim">{novel.author}</p>
      )}
      {stats && (
        <p className="mt-1 flex items-center gap-2.5 text-[11px] text-dim">
          <span className="inline-flex items-center gap-1">
            <BookOpen className="h-3 w-3" aria-hidden />
            {stats.chapters_count} cap.
          </span>
          {stats.rating_avg !== null && (
            <span className="inline-flex items-center gap-1">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden />
              {stats.rating_avg.toLocaleString("pt-BR", {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}
            </span>
          )}
        </p>
      )}
    </Link>
  );
}
