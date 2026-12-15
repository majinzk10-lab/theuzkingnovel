"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";

/**
 * Confirmação de idade para obras +18. A confirmação fica no perfil
 * (profiles.is_adult_confirmed) quando logado; visitante confirma na sessão.
 */
export function AgeGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "blocked" | "allowed">("checking");

  useEffect(() => {
    if (localStorage.getItem("tkn-age-confirmed") === "1") {
      setState("allowed");
      return;
    }
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setState("blocked");
      return;
    }
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        setState("blocked");
        return;
      }
      const { data: profile } = await supabase
        .from("my_profile")
        .select("is_adult_confirmed")
        .maybeSingle();
      setState(profile?.is_adult_confirmed ? "allowed" : "blocked");
    })();
  }, []);

  async function confirm() {
    localStorage.setItem("tkn-age-confirmed", "1");
    window.dispatchEvent(new Event("tkn-age-confirmed"));
    const supabase = getBrowserSupabase();
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser();
      if (userData.user) {
        await supabase
          .from("profiles")
          .update({ is_adult_confirmed: true })
          .eq("id", userData.user.id);
      }
    }
    setState("allowed");
  }

  if (state === "allowed") return <>{children}</>;
  if (state === "checking") {
    return <p className="text-sm text-dim">Verificando…</p>;
  }
  return (
    <div className="rounded-2xl border border-red-500/40 bg-surface p-6 text-center">
      <p className="font-serif text-3xl font-black text-red-500">+18</p>
      <h2 className="section-title mt-2">Conteúdo para maiores de idade</h2>
      <p className="mt-2 text-sm text-dim">
        Esta obra é da categoria +18. Confirme que você tem 18 anos ou mais para continuar.
      </p>
      <div className="mt-5 flex justify-center gap-3">
        <button
          onClick={confirm}
          className="inline-flex items-center justify-center rounded-xl bg-red-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-500/90"
        >
          Tenho 18 anos ou mais
        </button>
        <Link href="/" className="btn-ghost px-5">
          Voltar
        </Link>
      </div>
    </div>
  );
}
