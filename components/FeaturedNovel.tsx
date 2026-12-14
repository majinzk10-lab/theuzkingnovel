"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import type { Novel } from "@/lib/types";
import { NovelCover } from "./NovelCard";

interface ContinueInfo {
  novel: Novel;
  chapterNumber: number;
}

/**
 * Cartão de abertura da home: "Continuar lendo" quando o usuário logado
 * tem histórico; senão "Destaque" com a obra mais recente do catálogo.
 */
export function FeaturedNovel({ fallback }: { fallback: Novel | null }) {
  const [continueInfo, setContinueInfo] = useState<ContinueInfo | null>(null);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      const { data: history } = await supabase
        .from("reading_history")
        .select("novel_id, chapters(number)")
        .eq("user_id", userData.user.id)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!history) return;
      const { data: novel } = await supabase
        .from("novels")
        .select("*")
        .eq("id", history.novel_id)
        .maybeSingle();
      if (!novel) return;
      const chapter = history.chapters as unknown as { number: number } | null;
      setContinueInfo({
        novel: novel as Novel,
        chapterNumber: chapter?.number ?? 1,
      });
    })();
  }, []);

  const novel = continueInfo?.novel ?? fallback;
  if (!novel) {
    return (
      <section className="panel bg-gradient-to-br from-accent/20 via-surface to-primary/25 p-5">
        <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-base">
          Destaque
        </span>
        <h1 className="mt-3 font-serif text-2xl font-bold leading-tight">
          Novels traduzidas pela comunidade, com imagens geradas por IA
        </h1>
        <p className="mt-2 line-clamp-2 text-sm text-dim">
          Só obras próprias, licenciadas, autorizadas ou em domínio público.
          Cadastre sua chave NVIDIA ou Gemini, traduza em segundo plano e leia enquanto isso.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/adicionar" className="btn-primary">
            Adicionar a primeira novel
          </Link>
          <Link href="/guia" className="btn-ghost">
            Como funciona
          </Link>
        </div>
        <p className="mt-4 text-xs text-dim">
          Leitura gratuita, sem capítulos bloqueados por pagamento.
        </p>
      </section>
    );
  }

  const continuing = Boolean(continueInfo);
  return (
    <section className="panel overflow-hidden bg-gradient-to-br from-accent/20 via-surface to-primary/25 p-4 sm:p-5">
      <div className="flex gap-4">
        <Link href={`/obra/${novel.id}`} className="w-24 shrink-0 sm:w-32">
          <NovelCover novel={novel} />
        </Link>
        <div className="min-w-0 flex-1">
          <span className="rounded-full bg-accent px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-base">
            {continuing ? "Continuar lendo" : "Destaque"}
          </span>
          <h1 className="mt-2.5 line-clamp-2 font-serif text-2xl font-bold leading-tight">
            {novel.title}
          </h1>
          {novel.author && <p className="mt-1 truncate text-sm text-dim">{novel.author}</p>}
          {novel.synopsis && (
            <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink/85">
              {novel.synopsis}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Link
              href={
                continuing
                  ? `/ler/${novel.id}/${continueInfo!.chapterNumber}`
                  : `/obra/${novel.id}`
              }
              className="btn-primary"
            >
              <BookOpen className="h-4 w-4" aria-hidden />
              {continuing
                ? `Continuar no capítulo ${continueInfo!.chapterNumber}`
                : "Começar a ler"}
            </Link>
            <Link href={`/obra/${novel.id}`} className="btn-ghost">
              Ver detalhes
            </Link>
          </div>
        </div>
      </div>
      <p className="mt-4 border-t border-line/70 pt-3 text-xs text-dim">
        Leitura gratuita, sem capítulos bloqueados por pagamento.
      </p>
    </section>
  );
}
