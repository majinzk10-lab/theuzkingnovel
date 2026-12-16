"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, Info, X } from "lucide-react";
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
 * "Continuar de onde parou": cada obra com a capa, capítulo e progresso,
 * botão vermelho "Continuar" (vai direto ao capítulo) e botão "Ver obra"
 * (abre a página da obra com sinopse e capítulos). O X tira a obra da
 * lista e do histórico.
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

  return (
    <section aria-label="Continuar de onde parou">
      <h2 className="section-title mb-3">Continuar de onde parou</h2>
      <ul className="space-y-3">
        {items.map((item) => {
          const pct = Math.min(100, Math.max(0, Math.round(item.progress)));
          return (
            <li
              key={item.novel_id}
              className="relative rounded-2xl border border-primary/60 bg-surface p-3.5"
            >
              <button
                type="button"
                onClick={() => removeItem(item.novel_id)}
                aria-label={`Tirar ${item.novel_title} do Continuar de onde parou e do histórico`}
                title="Tirar do Continuar de onde parou e do histórico"
                className="absolute right-2 top-2 rounded-full p-1.5 text-dim hover:bg-surface2 hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
              <div className="flex gap-3.5">
                {item.cover_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.cover_url}
                    alt={`Capa de ${item.novel_title}`}
                    loading="lazy"
                    className="aspect-[2/3] w-[4.5rem] shrink-0 rounded-lg object-cover shadow sm:w-20"
                  />
                ) : (
                  <div className="flex aspect-[2/3] w-[4.5rem] shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent/30 to-primary/40 p-1 text-center font-serif text-[10px] font-bold leading-tight text-ink shadow sm:w-20">
                    {item.novel_title}
                  </div>
                )}
                <div className="min-w-0 flex-1 pr-6">
                  <p className="line-clamp-3 font-serif text-base font-bold leading-snug text-ink">
                    {item.novel_title}
                  </p>
                  <p className="mt-0.5 text-[13px] text-dim">
                    Capítulo {item.chapter_number} · {pct}% lido
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface2">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link
                      href={`/ler/${item.novel_id}/${item.chapter_number}`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-2 text-sm font-semibold text-white shadow hover:bg-red-500"
                    >
                      <BookOpen className="h-4 w-4" aria-hidden />
                      Continuar
                    </Link>
                    <Link
                      href={`/obra/${item.novel_id}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface2 px-3.5 py-2 text-sm font-semibold hover:text-accent"
                    >
                      <Info className="h-4 w-4" aria-hidden />
                      Ver obra
                    </Link>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
