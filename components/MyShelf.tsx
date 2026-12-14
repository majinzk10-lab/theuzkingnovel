"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";

interface ShelfItem {
  novel_id: string;
  title: string;
  cover_url: string | null;
  is_adult: boolean;
}

/** Minha estante: favoritos do usuário logado. */
export function MyShelf() {
  const [items, setItems] = useState<ShelfItem[] | null>(null);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setLoggedIn(false);
      setItems([]);
      return;
    }
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setLoggedIn(false);
        setItems([]);
        return;
      }
      setLoggedIn(true);
      const { data } = await supabase
        .from("favorites")
        .select("novel_id, novels(title, cover_url, is_adult)")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false });
      setItems(
        (data ?? []).map((row: Record<string, unknown>) => {
          const novel = row.novels as {
            title: string;
            cover_url: string | null;
            is_adult: boolean;
          } | null;
          return {
            novel_id: row.novel_id as string,
            title: novel?.title ?? "Obra",
            cover_url: novel?.cover_url ?? null,
            is_adult: Boolean(novel?.is_adult),
          };
        }),
      );
    })();
  }, []);

  return (
    <section aria-label="Minha estante" className="rounded-2xl border border-white/10 bg-graphite-900 p-4">
      <h2 className="font-bold">Minha estante</h2>
      {loggedIn === false && (
        <p className="mt-2 text-sm text-white/60">
          <Link href="/entrar" className="text-royal-purple hover:underline">Entre</Link>{" "}
          para ver seus favoritos e continuar de onde parou.
        </p>
      )}
      {items !== null && loggedIn && items.length === 0 && (
        <p className="mt-2 text-sm text-white/60">
          Nenhum favorito ainda. Abra uma novel e toque em “Favoritar”.
        </p>
      )}
      {items && items.length > 0 && (
        <div className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-3">
          {items.map((item) => (
            <Link key={item.novel_id} href={`/obra/${item.novel_id}`} className="block">
              <div className="relative aspect-[3/4] rounded-lg overflow-hidden bg-graphite-700">
                {item.cover_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.cover_url}
                    alt=""
                    loading="lazy"
                    className={`h-full w-full object-cover ${item.is_adult ? "blur-md scale-110" : ""}`}
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center p-2 text-center text-xs font-bold text-white/70">
                    {item.title}
                  </div>
                )}
              </div>
              <p className="mt-1 text-xs font-medium line-clamp-2">{item.title}</p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
