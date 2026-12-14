"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";

interface HistoryItem {
  novel_id: string;
  chapter_number: number;
  progress: number;
  novel_title: string;
  cover_url: string | null;
}

/** "Continue de onde parou" — última obra lida pelo usuário logado. */
export function ContinueReading() {
  const [items, setItems] = useState<HistoryItem[]>([]);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data } = await supabase
        .from("reading_history")
        .select("novel_id, progress, novels(title, cover_url), chapters(number)")
        .eq("user_id", userData.user.id)
        .order("updated_at", { ascending: false })
        .limit(6);
      if (!data) return;
      setItems(
        data.map((row: Record<string, unknown>) => {
          const novel = row.novels as { title: string; cover_url: string | null } | null;
          const chapter = row.chapters as { number: number } | null;
          return {
            novel_id: row.novel_id as string,
            chapter_number: chapter?.number ?? 1,
            progress: (row.progress as number) ?? 0,
            novel_title: novel?.title ?? "Obra",
            cover_url: novel?.cover_url ?? null,
          };
        }),
      );
    })();
  }, []);

  if (items.length === 0) return null;

  return (
    <section aria-label="Continue de onde parou">
      <h2 className="mb-3 font-bold">Continue de onde parou</h2>
      <div className="rail flex gap-3 overflow-x-auto pb-1">
        {items.map((item) => (
          <Link
            key={item.novel_id}
            href={`/ler/${item.novel_id}/${item.chapter_number}`}
            className="shrink-0 w-64 rounded-xl border border-white/10 bg-graphite-800 p-3 flex gap-3 hover:border-royal-purple/60"
          >
            {item.cover_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={item.cover_url} alt="" className="h-16 w-12 rounded object-cover" loading="lazy" />
            ) : (
              <div className="h-16 w-12 rounded bg-graphite-700" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{item.novel_title}</p>
              <p className="text-xs text-white/55">Capítulo {item.chapter_number}</p>
              <div className="mt-2 h-1.5 rounded bg-white/10">
                <div
                  className="h-full rounded bg-royal-purple"
                  style={{ width: `${Math.min(100, Math.max(0, item.progress))}%` }}
                />
              </div>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
