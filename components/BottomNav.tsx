"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Barra inferior: só Início, Biblioteca, Pesquisar e Adicionar. */
const ITEMS = [
  { href: "/", label: "Início", icon: "⌂" },
  { href: "/biblioteca", label: "Biblioteca", icon: "▦" },
  { href: "/biblioteca?foco=busca", label: "Pesquisar", icon: "⌕" },
  { href: "/adicionar", label: "Adicionar", icon: "+" },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 bg-graphite-950/95 backdrop-blur border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-5xl grid grid-cols-4">
        {ITEMS.map((item) => {
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href.split("?")[0]) &&
                !item.href.includes("foco");
          return (
            <Link
              key={item.label}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${
                active ? "text-white" : "text-white/55"
              }`}
            >
              <span className="text-lg leading-none" aria-hidden>
                {item.icon}
              </span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
