"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";

/** Leitura de capítulo de obra em revisão (dono/admin). */
export function PendingChapterGate({
  novelId,
  chapterNumber,
}: {
  novelId: string;
  chapterNumber: number;
}) {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "denied" }
    | { kind: "ok"; title: string; chapterTitle: string | null; text: string }
  >({ kind: "loading" });

  useEffect(() => {
    (async () => {
      const supabase = getBrowserSupabase();
      if (!supabase) return setState({ kind: "denied" });
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return setState({ kind: "denied" });
      const res = await fetch(
        `/api/novels/preview?id=${novelId}&chapter=${chapterNumber}`,
        { headers: { Authorization: `Bearer ${session.session.access_token}` } },
      );
      if (!res.ok) return setState({ kind: "denied" });
      const json = await res.json();
      setState({
        kind: "ok",
        title: json.novel.title,
        chapterTitle: json.chapter.title,
        text: json.chapter.translated_text ?? json.chapter.original_text ?? "",
      });
    })();
  }, [novelId, chapterNumber]);

  if (state.kind === "loading") {
    return <p className="py-10 text-center text-sm text-ink/70">Carregando…</p>;
  }
  if (state.kind === "denied") {
    return (
      <div className="panel mx-auto max-w-lg p-6 text-center">
        <h1 className="text-lg font-bold">Obra em revisão</h1>
        <p className="mt-2 text-sm text-ink/80">
          Este capítulo só fica disponível depois que a obra for aprovada.
        </p>
        <Link href={`/obra/${novelId}`} className="btn-primary mt-4 inline-flex px-5">
          Voltar à obra
        </Link>
      </div>
    );
  }
  return (
    <article className="mx-auto max-w-2xl space-y-4 px-1 py-4">
      <Link href={`/obra/${novelId}`} className="text-sm font-semibold text-violet-300">
        ← {state.title}
      </Link>
      <h1 className="text-xl font-extrabold">
        {chapterNumber} - {state.chapterTitle ?? `Capítulo ${chapterNumber}`}
      </h1>
      <div className="space-y-4 text-[1.05rem] leading-relaxed text-ink/95">
        {state.text.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
    </article>
  );
}
