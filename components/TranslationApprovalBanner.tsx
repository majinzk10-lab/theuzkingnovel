"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

/**
 * Banner de aprovação de tradução: a obra já está no ar; a tradução
 * automática aguarda o admin. O admin aprova/recusa direto aqui.
 */
export function TranslationApprovalBanner({
  novelId,
  translationStatus,
}: {
  novelId: string;
  translationStatus: string;
}) {
  const toast = useToast();
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return;
      const res = await fetch("/api/my-novels", {
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      setIsAdminUser(Boolean(json.isAdmin));
    })();
  }, []);

  if (translationStatus === "approved" && !done) return null;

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
      if (!res.ok) throw new Error(json.error ?? "Falha ao revisar.");
      toast(action === "approve" ? "Tradução aprovada! 🎉" : "Tradução recusada.", "success");
      setDone(action === "approve" ? "approved" : "rejected");
      window.location.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao revisar.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel border-amber-400/40 bg-amber-400/10 p-4 sm:p-5" aria-label="Aprovação de tradução">
      <p className="text-sm font-bold text-amber-200">
        {translationStatus === "rejected"
          ? "Tradução automática não aprovada"
          : "Tradução automática aguardando aprovação do admin"}
      </p>
      <p className="mt-1 text-sm text-ink/85">
        A obra já está no ar. Enquanto a tradução automática não é liberada,
        leia os capítulos com o tradutor do navegador (botão dentro do capítulo).
      </p>
      {isAdminUser && translationStatus === "pending" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => void review("approve")} disabled={busy} className="btn-primary px-5">
            <Check className="h-4 w-4" aria-hidden /> Aprovar tradução
          </button>
          <button onClick={() => void review("reject")} disabled={busy} className="btn-ghost px-5">
            <X className="h-4 w-4" aria-hidden /> Recusar
          </button>
        </div>
      )}
      {isAdminUser && translationStatus === "rejected" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => void review("approve")} disabled={busy} className="btn-primary px-5">
            <Check className="h-4 w-4" aria-hidden /> Aprovar tradução agora
          </button>
        </div>
      )}
    </section>
  );
}
