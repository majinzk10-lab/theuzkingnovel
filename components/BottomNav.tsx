"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Library, Plus, Search } from "lucide-react";

/**
 * Barra inferior só no celular/tablet: Início, Biblioteca, Pesquisar e
 * Adicionar. Tradução, Ajustes e Minha estante ficam nos três pontinhos.
 */
const ITEMS = [
  { href: "/", label: "Início", Icon: Home },
  { href: "/biblioteca", label: "Biblioteca", Icon: Library },
  { href: "/biblioteca?foco=busca", label: "Pesquisar", Icon: Search },
  { href: "/adicionar", label: "Adicionar", Icon: Plus },
];

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-base/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="mx-auto grid max-w-xl grid-cols-4">
        {ITEMS.map(({ href, label, Icon }) => {
          const active =
            href === "/"
              ? pathname === "/"
              : pathname.startsWith(href.split("?")[0]) && !href.includes("foco");
          return (
            <Link
              key={label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${
                active ? "text-accent" : "text-dim"
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
