"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo } from "./Logo";
import { getBrowserSupabase } from "@/lib/supabase/client";

/** Cabeçalho compacto: logo, busca rápida e menu ⋮ (Tradução, Ajustes, Minha estante). */
export function Header() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) =>
      setEmail(session?.user?.email ?? null),
    );
    return () => sub.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function signOut() {
    const supabase = getBrowserSupabase();
    await supabase?.auth.signOut();
    setOpen(false);
    window.location.href = "/";
  }

  return (
    <header className="sticky top-0 z-40 bg-graphite-950/90 backdrop-blur border-b border-white/10">
      <div className="mx-auto max-w-5xl px-3 h-14 flex items-center gap-3">
        <Logo />
        <form action="/biblioteca" className="flex-1 max-w-md ml-auto">
          <input
            name="q"
            type="search"
            placeholder="Pesquisar novels…"
            className="w-full rounded-full bg-graphite-800 border border-white/10 px-4 py-1.5 text-sm outline-none focus:border-royal-purple"
          />
        </form>
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setOpen((v) => !v)}
            aria-label="Mais opções"
            aria-expanded={open}
            className="w-10 h-10 rounded-full hover:bg-white/10 text-xl leading-none"
          >
            ⋮
          </button>
          {open && (
            <nav className="absolute right-0 mt-2 w-56 rounded-xl bg-graphite-800 border border-white/10 shadow-xl py-2 text-sm">
              <Link className="block px-4 py-2 hover:bg-white/5" href="/traducao" onClick={() => setOpen(false)}>
                Tradução
              </Link>
              <Link className="block px-4 py-2 hover:bg-white/5" href="/ajustes" onClick={() => setOpen(false)}>
                Ajustes
              </Link>
              <Link className="block px-4 py-2 hover:bg-white/5" href="/biblioteca?estante=1" onClick={() => setOpen(false)}>
                Minha estante
              </Link>
              <Link className="block px-4 py-2 hover:bg-white/5" href="/guia" onClick={() => setOpen(false)}>
                Guia do site
              </Link>
              <div className="my-2 border-t border-white/10" />
              {email ? (
                <>
                  <p className="px-4 py-1 text-xs text-white/50 truncate">{email}</p>
                  <button className="block w-full text-left px-4 py-2 hover:bg-white/5" onClick={signOut}>
                    Sair
                  </button>
                </>
              ) : (
                <>
                  <Link className="block px-4 py-2 hover:bg-white/5" href="/entrar" onClick={() => setOpen(false)}>
                    Entrar
                  </Link>
                  <Link className="block px-4 py-2 hover:bg-white/5" href="/cadastro" onClick={() => setOpen(false)}>
                    Criar conta
                  </Link>
                </>
              )}
            </nav>
          )}
        </div>
      </div>
    </header>
  );
}
