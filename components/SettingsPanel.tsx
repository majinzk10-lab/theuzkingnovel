"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

/** Ajustes da conta: perfil, confirmação +18 e atalhos. */
export function SettingsPanel() {
  const toast = useToast();
  const [email, setEmail] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setEmail(userData.user.email ?? null);
      const { data: profile } = await supabase
        .from("my_profile")
        .select("username, display_name, is_adult_confirmed")
        .maybeSingle();
      if (profile) {
        setUsername(profile.username ?? "");
        setDisplayName(profile.display_name ?? "");
        setAdultConfirmed(Boolean(profile.is_adult_confirmed));
      }
    })();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    setBusy(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        username: username.trim(),
        display_name: displayName.trim() || null,
        is_adult_confirmed: adultConfirmed,
      })
      .eq("id", userData.user.id);
    setBusy(false);
    toast(error ? error.message : "Ajustes salvos.", error ? "error" : "success");
  }

  const inputClass =
    "w-full rounded-lg bg-graphite-800 border border-white/10 px-3 py-2.5 text-sm outline-none focus:border-royal-purple";

  if (!email) {
    return (
      <div className="rounded-2xl border border-white/10 bg-graphite-900 p-6 text-center">
        <p className="font-semibold">Entre para ver seus ajustes</p>
        <Link href="/entrar" className="mt-4 inline-block rounded-full bg-royal-purple px-5 py-2.5 font-semibold">
          Entrar
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="rounded-2xl border border-white/10 bg-graphite-900 p-5 space-y-3">
        <h2 className="font-bold">Perfil</h2>
        <p className="text-sm text-white/55">{email}</p>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Nome de usuário" className={inputClass} />
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Nome de exibição" className={inputClass} />
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={adultConfirmed}
            onChange={(e) => setAdultConfirmed(e.target.checked)}
            className="h-4 w-4"
          />
          Confirmo que tenho 18 anos ou mais (libera a categoria +18)
        </label>
        <button disabled={busy} className="rounded-lg bg-royal-purple px-5 py-2.5 font-semibold disabled:opacity-50">
          {busy ? "Salvando…" : "Salvar ajustes"}
        </button>
      </form>

      <nav className="rounded-2xl border border-white/10 bg-graphite-900 p-5 text-sm space-y-2">
        <h2 className="font-bold">Atalhos</h2>
        <Link href="/traducao" className="block hover:text-royal-purple">Tradução e chave NVIDIA</Link>
        <Link href="/biblioteca?estante=1" className="block hover:text-royal-purple">Minha estante</Link>
        <Link href="/guia" className="block hover:text-royal-purple">Guia do site</Link>
        <Link href="/termos" className="block hover:text-royal-purple">Termos de uso</Link>
        <Link href="/privacidade" className="block hover:text-royal-purple">Privacidade</Link>
        <Link href="/direitos" className="block hover:text-royal-purple">Direitos e denúncia</Link>
      </nav>
    </div>
  );
}
