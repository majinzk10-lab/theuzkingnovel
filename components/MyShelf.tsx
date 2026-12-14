"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { NovelCover } from "./NovelCard";

interface ShelfItem {
  novel_id: string;
  title: string;
  author: string | null;
  cover_url: string | null;
  genres: string[];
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
        .select("novel_id, novels(title, author, cover_url, genres, is_adult)")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: false });
      setItems(
        (data ?? []).map((row: Record<string, unknown>) => {
          const novel = row.novels as {
            title: string;
            author: string | null;
            cover_url: string | null;
            genres: string[];
            is_adult: boolean;
          } | null;
          return {
            novel_id: row.novel_id as string,
            title: novel?.title ?? "Obra",
            author: novel?.author ?? null,
            cover_url: novel?.cover_url ?? null,
            genres: novel?.genres ?? [],
            is_adult: Boolean(novel?.is_adult),
          };
        }),
      );
    })();
  }, []);

  return (
    <section aria-label="Minha estante" className="panel p-4">
      <h2 className="section-title">Minha estante</h2>
      {loggedIn === false && (
        <p className="mt-2 text-sm text-dim">
          <Link href="/entrar" className="font-semibold text-accent hover:underline">Entre</Link>{" "}
          para ver seus favoritos, histórico e marcadores.
        </p>
      )}
      {items !== null && loggedIn && items.length === 0 && (
        <p className="mt-2 text-sm text-dim">
          Nenhum favorito ainda. Abra uma novel e toque em “Favoritar”.
        </p>
      )}
      {items && items.length > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-x-3.5 gap-y-5 sm:grid-cols-6">
          {items.map((item) => (
            <Link key={item.novel_id} href={`/obra/${item.novel_id}`} className="block">
              <NovelCover
                novel={{
                  title: item.title,
                  author: item.author,
                  cover_url: item.cover_url,
                  genres: item.genres,
                  is_adult: item.is_adult,
                }}
              />
              <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-snug">
                {item.title}
              </p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
