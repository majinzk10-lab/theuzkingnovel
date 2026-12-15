"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";

interface Counts {
  done: number;
  queued: number;
  processing: number;
}

/**
 * Aviso flutuante do espaço aprovado: pill acima da barra inferior com
 * spinner "Gerando imagens em segundo plano · N prontos · M na fila".
 * Aparece quando há trabalho ativo do usuário logado, some sozinho em
 * ~7s (ou no X) e volta se os números mudarem. Sem histórico de erros.
 */
export function TranslationPill() {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [visible, setVisible] = useState(false);
  const lastSignature = useRef("");
  const hideTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setCounts(null);
      return;
    }
    const { data } = await supabase
      .from("translation_jobs")
      .select("status")
      .eq("user_id", userData.user.id)
      .limit(1000);
    if (!data) return;
    const next: Counts = {
      done: data.filter((j) => j.status === "completed" || j.status === "published").length,
      queued: data.filter((j) => j.status === "queued").length,
      processing: data.filter((j) => j.status === "processing").length,
    };
    setCounts(next);
    const active = next.queued + next.processing > 0;
    const signature = `${next.done}/${next.queued}/${next.processing}`;
    if (active && signature !== lastSignature.current) {
      lastSignature.current = signature;
      setVisible(true);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
      hideTimer.current = window.setTimeout(() => setVisible(false), 7000);
    }
    if (!active) setVisible(false);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => {
      clearInterval(timer);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
  }, [load]);

  if (!counts || !visible) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6">
      <div className="pointer-events-auto flex max-w-full items-center gap-2.5 rounded-full border border-line bg-surface2/95 py-2 pl-4 pr-2 text-[13px] font-medium text-ink shadow-2xl backdrop-blur">
        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" aria-hidden />
        <Link href="/traducao" className="truncate">
          Gerando imagens em segundo plano · {counts.done} prontos ·{" "}
          {counts.queued + counts.processing} na fila
        </Link>
        <button
          onClick={() => setVisible(false)}
          aria-label="Fechar aviso de tradução"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-dim hover:bg-surface hover:text-ink"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
