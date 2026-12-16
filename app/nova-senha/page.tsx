"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "@/components/Toasts";

export default function NovaSenhaPage() {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setReady(false);
      return;
    }
    (async () => {
      const { data } = await supabase.auth.getSession();
      setReady(Boolean(data.session));
    })();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      toast("Senha nova salva! Bem-vindo de volta.", "success");
      window.location.href = "/";
    } catch {
      toast("Não consegui salvar a senha. Pede um novo link e tenta de novo.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel mx-auto max-w-sm p-6">
      <h1 className="page-title mb-2">Criar nova senha</h1>
      {ready === null && <p className="text-sm text-dim">Verificando seu link…</p>}
      {ready === false && (
        <p className="text-sm text-dim">
          Esse link não está mais válido.{" "}
          <Link href="/recuperar" className="font-semibold text-accent hover:underline">
            Pede um novo link de recuperação
          </Link>
          .
        </p>
      )}
      {ready && (
        <form onSubmit={submit} className="space-y-3">
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Nova senha (mínimo 6 caracteres)"
            className="input"
          />
          <button disabled={busy} className="btn-primary w-full">
            {busy ? "Salvando…" : "Salvar nova senha"}
          </button>
        </form>
      )}
    </div>
  );
}
