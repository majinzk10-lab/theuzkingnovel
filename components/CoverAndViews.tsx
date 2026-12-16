"use client";

import { useEffect, useState } from "react";
import { Eye, Sparkles } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

export function ViewCounter({ novelId, chapterId }: { novelId: string; chapterId?: string }) {
  useEffect(() => {
    fetch("/api/views", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ novelId, chapterId }),
    }).catch(() => {});
  }, [novelId, chapterId]);
  return null;
}

export function GenerateCover({
  novelId,
  ownerId,
  adminLocked,
}: {
  novelId: string;
  ownerId?: string;
  adminLocked?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // Capa só o dono ou o admin alteram; obra travada pelo admin, só ele.
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    (async () => {
      const supabase = getBrowserSupabase();
      if (!supabase) return;
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return;
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", session.session.user.id)
        .maybeSingle();
      const isAdmin = profile?.role === "admin";
      setAllowed(isAdmin || (!adminLocked && ownerId === session.session.user.id));
    })();
  }, [ownerId, adminLocked]);
  if (!allowed) return null;
  async function generate() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      toast("Entre na sua conta para gerar a capa.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/cover", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({ novelId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao gerar a capa.");
      toast("Capa gerada com IA!", "success");
      window.location.reload();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao gerar a capa.", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={generate} disabled={busy} className="btn-ghost mt-2 w-full text-xs">
      <Sparkles className="h-3.5 w-3.5" aria-hidden />
      {busy ? "Gerando capa…" : "Gerar capa com IA"}
    </button>
  );
}

export function ViewsLabel({ count }: { count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Eye className="h-4 w-4" aria-hidden />
      {count.toLocaleString("pt-BR")} visualização(ões)
    </span>
  );
}
