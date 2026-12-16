"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, X } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";

interface HistoryItem {
  novel_id: string;
  chapter_number: number;
  progress: number;
  novel_title: string;
  cover_url: string | null;
  is_adult: boolean;
}

/**
 * "Continuar de onde parou": cartão de borda roxa com mini-capa, capítulo,
 * % lido, barra de progresso roxa e botão "Ler capítulo N".
 */
export function ContinueReading() {
  const [items, setItems] = useState<HistoryItem[]>([]);

  async function removeItem(novelId: string) {
    setItems((prev) => prev.filter((i) => i.novel_id !== novelId));
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    await supabase
      .from("reading_history")
      .delete()
      .eq("user_id", userData.user.id)
      .eq("novel_id", novelId);
  }

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data } = await supabase
        .from("reading_history")
        .select("novel_id, progress, novels(title, cover_url, is_adult), chapters(number)")
        .eq("user_id", userData.user.id)
        .order("updated_at", { ascending: false })
        .limit(6);
      if (!data) return;
      setItems(
        data.map((row: Record<string, unknown>) => {
          const novel = row.novels as {
            title: string;
            cover_url: string | null;
            is_adult: boolean;
          } | null;
          const chapter = row.chapters as { number: number } | null;
          return {
            novel_id: row.novel_id as string,
            chapter_number: chapter?.number ?? 1,
            progress: (row.progress as number) ?? 0,
            novel_title: novel?.title ?? "Obra",
            cover_url: novel?.cover_url ?? null,
            is_adult: Boolean(novel?.is_adult),
          };
        }),
      );
    })();
  }, []);

  if (items.length === 0) return null;
  const [first, ...rest] = items;
  const pct = Math.min(100, Math.max(0, Math.round(first.progress)));

  return (
    <section aria-label="Continuar de onde parou">
      <h2 className="section-title mb-3">Continuar de onde parou</h2>
      <div className="relative rounded-2xl border border-primary/60 bg-surface p-4">
        <button
          type="button"
          onClick={() => removeItem(first.novel_id)}
          aria-label={`Tirar ${first.novel_title} do Continuar de onde parou e do histórico`}
          title="Tirar do Continuar de onde parou e do histórico"
          className="absolute right-2.5 top-2.5 rounded-full p-1.5 text-dim hover:bg-surface2 hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <div className="flex gap-3.5">
          {first.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={first.cover_url}
              alt=""
              loading="lazy"
              className={`aspect-[2/3] w-14 shrink-0 rounded-lg object-cover ${
                first.is_adult ? "blur-[3px]" : ""
              }`}
            />
          ) : (
            <div className="flex aspect-[2/3] w-14 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent/30 to-primary/40 p-1 text-center font-serif text-[10px] font-bold leading-tight">
              {first.novel_title}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-serif text-base font-bold">{first.novel_title}</p>
            <p className="mt-0.5 text-[13px] text-dim">
              Capítulo {first.chapter_number} · {pct}% lido
            </p>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface2">
              <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
            <Link
              href={`/ler/${first.novel_id}/${first.chapter_number}`}
              className="btn-primary mt-3 px-3.5 py-2"
            >
              <BookOpen className="h-4 w-4" aria-hidden />
              Ler capítulo {first.chapter_number}
            </Link>
          </div>
        </div>
        {rest.length > 0 && (
          <ul className="mt-4 divide-y divide-line/70 border-t border-line/70">
            {rest.map((item) => (
              <li key={item.novel_id} className="flex items-center gap-1">
                <Link
                  href={`/ler/${item.novel_id}/${item.chapter_number}`}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2.5 text-sm hover:text-accent"
                >
                  <span className="truncate font-medium">{item.novel_title}</span>
                  <span className="shrink-0 text-xs text-dim">
                    Cap. {item.chapter_number} · {Math.round(item.progress)}%
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => removeItem(item.novel_id)}
                  aria-label={`Tirar ${item.novel_title} do Continuar de onde parou e do histórico`}
                  title="Tirar do Continuar de onde parou e do histórico"
                  className="shrink-0 rounded-full p-1.5 text-dim hover:bg-surface2 hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
