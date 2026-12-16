"use client";

import Link from "next/link";
import { useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "@/components/Toasts";

export default function RecuperarPage() {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/nova-senha`,
      });
      if (error) throw error;
      setSent(true);
    } catch {
      toast("Não consegui enviar agora. Tente de novo em instantes.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel mx-auto max-w-sm p-6">
      <h1 className="page-title mb-2">Esqueci minha senha</h1>
      {sent ? (
        <p className="text-sm text-dim">
          Se esse e-mail tiver uma conta no TK NOVELS, enviamos um link para
          criar uma nova senha. Olha sua caixa de entrada (e o spam, por via
          das dúvidas).
        </p>
      ) : (
        <>
          <p className="mb-4 text-sm text-dim">
            Coloca o e-mail da sua conta que a gente te manda um link para
            criar uma nova senha.
          </p>
          <form onSubmit={submit} className="space-y-3">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Seu e-mail"
              className="input"
            />
            <button disabled={busy} className="btn-primary w-full">
              {busy ? "Enviando…" : "Enviar link de recuperação"}
            </button>
          </form>
        </>
      )}
      <p className="mt-4 text-center text-sm text-dim">
        Lembrou a senha?{" "}
        <Link href="/entrar" className="font-semibold text-accent hover:underline">
          Entrar
        </Link>
      </p>
    </div>
  );
}
