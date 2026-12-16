"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "@/components/Toasts";

interface PendingNovel {
  id: string;
  title: string;
  author: string | null;
  synopsis: string | null;
  cover_url: string | null;
  genres: string[];
  is_adult: boolean;
  rights_type: string;
  ownerUsername: string;
  chaptersCount: number;
  created_at: string;
}

export default function RevisaoPage() {
  const toast = useToast();
  const [pending, setPending] = useState<PendingNovel[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load() {
    const supabase = getBrowserSupabase();
    if (!supabase) return setDenied(true);
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return setDenied(true);
    const res = await fetch("/api/admin/pending", {
      headers: { Authorization: `Bearer ${session.session.access_token}` },
    });
    if (!res.ok) return setDenied(true);
    const json = await res.json();
    setPending(json.pending ?? []);
  }

  useEffect(() => {
    void load();
  }, []);

  async function review(novelId: string, action: "approve" | "reject") {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    setBusyId(novelId);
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
      toast(action === "approve" ? "Tradução aprovada! 🎉" : "Tradução recusada.", "success");
      setPending((list) => (list ?? []).filter((n) => n.id !== novelId));
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro na revisão.", "error");
    } finally {
      setBusyId(null);
    }
  }

  if (denied) {
    return (
      <div className="panel mx-auto max-w-lg p-6 text-center">
        <h1 className="text-lg font-bold">Solicitações de tradução</h1>
        <p className="mt-2 text-sm text-ink/80">
          Esta página é só do admin do site. Entre com a conta de admin para aprovar traduções.
        </p>
      </div>
    );
  }
  if (pending === null) {
    return <p className="py-10 text-center text-sm text-ink/70">Carregando…</p>;
  }
  return (
    <div className="space-y-5">
      <h1 className="page-title">Solicitações de tradução ({pending.length})</h1>
      <p className="text-sm text-ink/70">
        Estas obras já estão no ar (leitura com o tradutor do navegador).
        Aprovar libera a tradução automática pelas máquinas.
      </p>
      {pending.length === 0 && (
        <p className="panel p-5 text-sm text-ink/80">
          Nenhuma tradução aguardando aprovação. 🎉
        </p>
      )}
      {pending.map((novel) => (
        <section key={novel.id} className="panel p-4 sm:p-5">
          <div className="flex gap-4">
            {novel.cover_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={novel.cover_url}
                alt={`Capa de ${novel.title}`}
                className="h-28 w-20 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold">{novel.title}</h2>
              <p className="text-sm text-ink/70">
                {novel.author ? `por ${novel.author} · ` : ""}
                enviada por {novel.ownerUsername} · {novel.chaptersCount} capítulo(s)
                {novel.is_adult ? " · +18" : ""}
              </p>
              <p className="mt-1 text-xs text-ink/60">
                Direitos declarados: {novel.rights_type}
                {novel.genres.length ? ` · ${novel.genres.join(", ")}` : ""}
              </p>
              {novel.synopsis && (
                <p className="mt-2 line-clamp-3 text-sm text-ink/85">{novel.synopsis}</p>
              )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={`/obra/${novel.id}`} className="btn-ghost px-4">
              Ver obra e capítulos
            </Link>
            <button
              onClick={() => void review(novel.id, "approve")}
              disabled={busyId === novel.id}
              className="btn-primary px-5"
            >
              <Check className="h-4 w-4" aria-hidden /> Aprovar
            </button>
            <button
              onClick={() => void review(novel.id, "reject")}
              disabled={busyId === novel.id}
              className="btn-ghost px-5"
            >
              <X className="h-4 w-4" aria-hidden /> Recusar
            </button>
          </div>
        </section>
      ))}
    </div>
  );
}
