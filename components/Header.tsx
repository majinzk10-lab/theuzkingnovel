"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BookMarked, CircleUserRound, Languages, MessagesSquare, MoreVertical, Search, Settings, Trophy } from "lucide-react";
import { Logo } from "./Logo";
import { getBrowserSupabase } from "@/lib/supabase/client";

const MENU_ITEMS = [
  {
    href: "/perfil",
    title: "Meu perfil",
    hint: "Foto, XP, nível e capítulos lidos",
    Icon: CircleUserRound,
  },
  {
    href: "/ranking",
    title: "Ranking de leitores",
    hint: "Top 3 maiores leitores",
    Icon: Trophy,
  },
  {
    href: "/comunidade",
    title: "Comunidade",
    hint: "Conversa e comentários dos leitores",
    Icon: MessagesSquare,
  },
  {
    href: "/traducao",
    title: "Tradução",
    hint: "Chave NVIDIA · modelo automático",
    Icon: Languages,
  },
  {
    href: "/ajustes",
    title: "Ajustes",
    hint: "Perfil, contribuições e catálogo",
    Icon: Settings,
  },
  {
    href: "/biblioteca?estante=1",
    title: "Minha estante",
    hint: "Favoritos, histórico e marcadores",
    Icon: BookMarked,
  },
];

/**
 * Topo do espaço aprovado: logo + nome, busca (digitar leva à Biblioteca),
 * Entrar ou avatar e três pontinhos à direita. No celular a busca desce
 * para a segunda linha, largura total.
 */
export function Header() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [email, setEmail] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchTimer = useRef<number | null>(null);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    async function loadUser() {
      const { data } = await supabase!.auth.getUser();
      setEmail(data.user?.email ?? null);
      if (data.user) {
        const { data: profile } = await supabase!
          .from("my_profile")
          .select("username, avatar_url")
          .maybeSingle();
        setUsername(profile?.username ?? null);
        setAvatarUrl(profile?.avatar_url ?? null);
      } else {
        setUsername(null);
        setAvatarUrl(null);
      }
    }
    loadUser();
    const { data: sub } = supabase.auth.onAuthStateChange(() => loadUser());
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

  function onSearchChange(value: string) {
    setQuery(value);
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    const q = value.trim();
    if (q.length < 2) return;
    searchTimer.current = window.setTimeout(() => {
      router.replace(`/biblioteca?q=${encodeURIComponent(q)}`);
    }, 600);
  }

  function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/biblioteca?q=${encodeURIComponent(q)}` : "/biblioteca?foco=busca");
  }

  async function signOut() {
    const supabase = getBrowserSupabase();
    await supabase?.auth.signOut();
    setOpen(false);
    window.location.href = "/";
  }

  const searchForm = (className: string) => (
    <form onSubmit={onSearchSubmit} className={className} role="search">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
          aria-hidden
        />
        <input
          value={query}
          onChange={(e) => onSearchChange(e.target.value)}
          type="search"
          placeholder="Buscar por título ou autor"
          aria-label="Buscar por título ou autor"
          className="w-full rounded-xl border border-line bg-surface2 py-2 pl-9 pr-3 text-sm text-ink outline-none placeholder:text-dim/80 focus:border-primary"
        />
      </div>
    </form>
  );

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-base/95 backdrop-blur">
      <div className="mx-auto max-w-6xl px-4">
        <div className="flex h-14 items-center gap-3">
          <Logo />
          {searchForm("ml-auto hidden w-full max-w-md flex-1 sm:block")}
          <div className="ml-auto flex items-center gap-1 sm:ml-0">
            {email ? (
              <Link
                href="/perfil"
                aria-label={`Meu perfil${username ? `: ${username}` : ""}`}
                title={username ?? email}
                className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-primary text-sm font-bold text-white"
              >
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  (username ?? email).charAt(0).toUpperCase()
                )}
              </Link>
            ) : (
              <Link href="/entrar" className="btn-ghost px-3 py-1.5">
                Entrar
              </Link>
            )}
            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setOpen((v) => !v)}
                aria-label="Mais opções"
                aria-expanded={open}
                className="flex h-10 w-10 items-center justify-center rounded-full text-ink hover:bg-surface2"
              >
                <MoreVertical className="h-5 w-5" aria-hidden />
              </button>
              {open && (
                <nav className="absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
                  {MENU_ITEMS.map(({ href, title, hint, Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      onClick={() => setOpen(false)}
                      className="flex items-center gap-3 px-4 py-3 hover:bg-surface2"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
                        <Icon className="h-[18px] w-[18px]" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink">{title}</span>
                        <span className="block truncate text-xs text-dim">{hint}</span>
                      </span>
                    </Link>
                  ))}
                  <div className="border-t border-line" />
                  <Link
                    href="/guia"
                    onClick={() => setOpen(false)}
                    className="block px-4 py-2.5 text-sm text-ink hover:bg-surface2"
                  >
                    Guia do site
                  </Link>
                  {email ? (
                    <>
                      <p className="truncate px-4 py-1 text-xs text-dim">
                        {username ? `@${username} · ` : ""}
                        {email}
                      </p>
                      <button
                        className="block w-full px-4 py-2.5 text-left text-sm text-ink hover:bg-surface2"
                        onClick={signOut}
                      >
                        Sair
                      </button>
                    </>
                  ) : (
                    <Link
                      href="/cadastro"
                      onClick={() => setOpen(false)}
                      className="block px-4 py-2.5 text-sm text-ink hover:bg-surface2"
                    >
                      Criar conta
                    </Link>
                  )}
                </nav>
              )}
            </div>
          </div>
        </div>
        {pathname !== "/biblioteca" && (
          <div className="pb-3 sm:hidden">{searchForm("w-full")}</div>
        )}
      </div>
    </header>
  );
}
