"use client";

import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

/**
 * Barra de pesquisa da Biblioteca: ao tocar nela, abre o modo de busca
 * com todas as obras do site para pesquisar.
 */
export function BibliotecaSearchBar() {
  const router = useRouter();
  return (
    <div className="relative">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
        aria-hidden
      />
      <input
        placeholder="Buscar por título ou autor"
        aria-label="Buscar por título ou autor"
        onFocus={() => router.push("/biblioteca?busca=1&foco=busca")}
        className="input pl-9"
      />
    </div>
  );
}
