"use client";

import Link from "next/link";
import { useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { isSupabaseConfigured, CONFIG_PENDING_MESSAGE } from "@/lib/supabase/config";
import { useToast } from "./Toasts";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) {
      toast(CONFIG_PENDING_MESSAGE, "error");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { username: username.trim() } },
        });
        if (error) throw error;
        toast("Conta criada. Confirme seu e-mail se o site pedir, depois entre.", "success");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        toast("Bem-vindo de volta!", "success");
        window.location.href = "/";
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Falha na autenticação.", "error");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-lg bg-graphite-800 border border-white/10 px-3 py-2.5 text-sm outline-none focus:border-royal-purple";

  return (
    <div className="mx-auto max-w-sm rounded-2xl border border-white/10 bg-graphite-900 p-6">
      <h1 className="text-xl font-black">
        {mode === "signup" ? "Criar conta" : "Entrar"}
      </h1>
      <p className="mt-1 text-sm text-white/60">
        Cada pessoa tem seu usuário e senha, com estante, favoritos, histórico,
        fila de tradução e chave NVIDIA próprios.
      </p>
      {!isSupabaseConfigured() && (
        <p className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          {CONFIG_PENDING_MESSAGE}
        </p>
      )}
      <form onSubmit={submit} className="mt-5 space-y-3">
        {mode === "signup" && (
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="Nome de usuário (aparece no ranking e nos créditos)"
            required
            minLength={3}
            maxLength={30}
            className={inputClass}
          />
        )}
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="E-mail"
          required
          className={inputClass}
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Senha"
          required
          minLength={6}
          className={inputClass}
        />
        <button
          disabled={busy}
          className="w-full rounded-lg bg-royal-purple px-4 py-2.5 font-semibold disabled:opacity-50"
        >
          {busy ? "Aguarde…" : mode === "signup" ? "Criar minha conta" : "Entrar"}
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-white/60">
        {mode === "signup" ? (
          <>Já tem conta? <Link href="/entrar" className="text-royal-purple hover:underline">Entrar</Link></>
        ) : (
          <>Ainda não tem conta? <Link href="/cadastro" className="text-royal-purple hover:underline">Criar conta</Link></>
        )}
      </p>
    </div>
  );
}
