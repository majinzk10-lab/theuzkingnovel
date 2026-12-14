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
    if (sessionStorage.getItem("tkn-age-confirmed") === "1") {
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
    sessionStorage.setItem("tkn-age-confirmed", "1");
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
    return <p className="text-sm text-white/55">Verificando…</p>;
  }
  return (
    <div className="rounded-2xl border border-royal-red/40 bg-graphite-900 p-6 text-center">
      <p className="text-3xl font-black text-royal-red">+18</p>
      <h2 className="mt-2 font-bold">Conteúdo para maiores de idade</h2>
      <p className="mt-2 text-sm text-white/65">
        Esta obra é da categoria +18. Confirme que você tem 18 anos ou mais para continuar.
      </p>
      <div className="mt-5 flex justify-center gap-3">
        <button
          onClick={confirm}
          className="rounded-full bg-royal-red px-5 py-2.5 font-semibold text-white"
        >
          Tenho 18 anos ou mais
        </button>
        <Link href="/" className="rounded-full border border-white/25 px-5 py-2.5 font-semibold">
          Voltar
        </Link>
      </div>
    </div>
  );
}
