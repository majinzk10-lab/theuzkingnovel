"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

interface PreviewNovel {
  id: string;
  title: string;
  author: string | null;
  synopsis: string | null;
  review_status: string;
  ownerUsername?: string;
}

interface PreviewChapter {
  number: number;
  title: string | null;
  is_translated: boolean;
}

/**
 * Obra ainda não publicada (em revisão): só o dono e o admin veem.
 * O admin aprova/recusa direto daqui.
 */
export function PendingNovelGate({ novelId }: { novelId: string }) {
  const toast = useToast();
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "denied" }
    | { kind: "ok"; novel: PreviewNovel; chapters: PreviewChapter[]; isAdmin: boolean }
  >({ kind: "loading" });
  const [busy, setBusy] = useState(false);

  async function load() {
    const supabase = getBrowserSupabase();
    if (!supabase) return setState({ kind: "denied" });
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return setState({ kind: "denied" });
    const res = await fetch(`/api/novels/preview?id=${novelId}`, {
      headers: { Authorization: `Bearer ${session.session.access_token}` },
    });
    if (!res.ok) return setState({ kind: "denied" });
    const json = await res.json();
    setState({ kind: "ok", novel: json.novel, chapters: json.chapters, isAdmin: json.isAdmin });
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novelId]);

  async function review(action: "approve" | "reject") {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/review", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({ novelId, action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha na revisão.");
      toast(
        action === "approve" ? "Obra aprovada e publicada! 🎉" : "Obra recusada.",
        "success",
      );
      if (action === "approve") setTimeout(() => window.location.reload(), 1000);
      else void load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro na revisão.", "error");
    } finally {
      setBusy(false);
    }
  }

  if (state.kind === "loading") {
    return <p className="py-10 text-center text-sm text-ink/70">Carregando…</p>;
  }
  if (state.kind === "denied") {
    return (
      <div className="panel mx-auto max-w-lg p-6 text-center">
        <Clock className="mx-auto h-8 w-8 text-amber-300" aria-hidden />
        <h1 className="mt-3 text-lg font-bold">Obra em revisão</h1>
        <p className="mt-2 text-sm text-ink/80">
          Esta obra foi enviada e está aguardando a aprovação do admin.
          Ela aparece para todo mundo assim que for aprovada.
        </p>
        <Link href="/" className="btn-primary mt-4 inline-flex px-5">
          Voltar ao início
        </Link>
      </div>
    );
  }
  const { novel, chapters, isAdmin } = state;
  const statusLabel =
    novel.review_status === "pending"
      ? "Aguardando aprovação"
      : novel.review_status === "rejected"
        ? "Não aprovada"
        : "Aprovada";
  return (
    <div className="space-y-5">
      <section className="panel p-4 sm:p-5">
        <p className="text-xs font-bold uppercase tracking-wide text-amber-300">
          {statusLabel}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold">{novel.title}</h1>
        {novel.author && <p className="mt-1 text-sm text-ink/70">por {novel.author}</p>}
        {novel.ownerUsername && (
          <p className="mt-1 text-sm text-ink/70">Enviada por {novel.ownerUsername}</p>
        )}
        {novel.synopsis && (
          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink/90">
            {novel.synopsis}
          </p>
        )}
        {isAdmin && novel.review_status === "pending" && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              onClick={() => void review("approve")}
              disabled={busy}
              className="btn-primary px-5"
            >
              <Check className="h-4 w-4" aria-hidden /> Aprovar e publicar
            </button>
            <button
              onClick={() => void review("reject")}
              disabled={busy}
              className="btn-ghost px-5"
            >
              <X className="h-4 w-4" aria-hidden /> Recusar
            </button>
          </div>
        )}
      </section>
      <section className="panel p-4 sm:p-5" aria-label="Capítulos enviados">
        <h2 className="section-title">Capítulos ({chapters.length})</h2>
        <ul className="mt-3 space-y-1.5">
          {chapters.slice(0, 60).map((c) => (
            <li key={c.number}>
              <Link
                href={`/ler/${novelId}/${c.number}`}
                className="block rounded-lg px-3 py-2 text-sm hover:bg-white/5"
              >
                {c.number} - {c.title ?? `Capítulo ${c.number}`}
                {c.is_translated ? " · Traduzido" : ""}
              </Link>
            </li>
          ))}
        </ul>
        {chapters.length > 60 && (
          <p className="mt-2 text-xs text-ink/60">…e mais {chapters.length - 60} capítulos.</p>
        )}
      </section>
    </div>
  );
}
