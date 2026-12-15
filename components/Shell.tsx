"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Header } from "./Header";
import { BottomNav } from "./BottomNav";
import { TranslationPill } from "./TranslationPill";

/**
 * Invólucro do site. O leitor (/ler/...) é tela cheia, sem header nem
 * barra inferior; nas demais telas entram topo, conteúdo e barra.
 */
export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith("/ler/")) return <>{children}</>;
  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-4 lg:pb-12">
        {children}
        <footer className="mt-10 border-t border-line pt-4 text-center text-xs text-dim">
          Site desenvolvido por uma só pessoa:{" "}
          <span className="font-bold text-ink">TheuzKaiser</span>
        </footer>
      </main>
      <BottomNav />
      <TranslationPill />
    </>
  );
}
