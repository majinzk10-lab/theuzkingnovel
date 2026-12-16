"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Lock, Send } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { LOGO_DATA_URI } from "@/lib/logo-data";

const TELEGRAM_URL = "https://t.me/TKNovelsAcessoBot";

/**
 * Tela de acesso do site privado: quem não liberou o acesso fica aqui,
 * sem ver o site. A liberação é uma vez só (código de indicação ou senha
 * especial) e fica salva na conta.
 */
export function AccessGate() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "guest" | "locked" | "granted">("loading");
  const [mode, setMode] = useState<"code" | "password">("code");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function syncSession(): Promise<boolean> {
    const supabase = getBrowserSupabase();
    if (!supabase) return false;
    const { data } = await supabase.auth.getSession();
    if (!data.session) return false;
    const res = await fetch("/api/access/session", {
      method: "POST",
      headers: { Authorization: `Bearer ${data.session.access_token}` },
    }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { access?: boolean } | null;
    return Boolean(json?.access);
  }

  useEffect(() => {
    (async () => {
      const supabase = getBrowserSupabase();
      const { data } = (await supabase?.auth.getSession()) ?? { data: null };
      if (!data?.session) {
        setState("guest");
        return;
      }
      const access = await syncSession();
      if (access) {
        setState("granted");
        router.replace("/");
        router.refresh();
      } else {
        setState("locked");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit() {
    if (!value.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const supabase = getBrowserSupabase();
      const { data } = (await supabase?.auth.getSession()) ?? { data: null };
      if (!data?.session) {
        setState("guest");
        return;
      }
      const res = await fetch("/api/access/redeem", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify(mode === "code" ? { code: value.trim() } : { password: value }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(json?.error ?? "Não consegui liberar o acesso agora. Tente de novo.");
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Não consegui liberar o acesso agora. Tente de novo.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-5 py-10 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={LOGO_DATA_URI} alt="TK NOVELS" width={72} height={72} className="h-16 w-16 rounded-2xl ring-1 ring-line" />
      <h1 className="mt-4 text-2xl font-extrabold">TK NOVELS</h1>
      <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-violet-300">
        <Lock className="h-4 w-4" aria-hidden /> Site privado
      </p>
      <p className="mt-3 text-sm leading-relaxed text-dim">
        Este site é só para o TheuzKaiser e amigos. Para entrar, você precisa
        de um <strong className="text-ink">código de indicação</strong> ou da{" "}
        <strong className="text-ink">senha especial</strong> — peça o seu no
        Telegram. A liberação é uma vez só e fica salva na sua conta.
      </p>
      <a
        href={TELEGRAM_URL}
        target="_blank"
        rel="noreferrer"
        className="btn-primary mt-4 inline-flex px-5"
      >
        <Send className="h-4 w-4" aria-hidden /> Pedir acesso no Telegram (@TKNovelsAcessoBot)
      </a>

      {state === "loading" && <p className="mt-8 text-sm text-dim">Verificando sua conta…</p>}

      {state === "guest" && (
        <div className="mt-8 w-full space-y-3">
          <p className="text-sm text-dim">Já tem conta e código? Entre para liberar o acesso.</p>
          <div className="flex justify-center gap-2">
            <Link href="/entrar" className="btn-primary px-5">Entrar</Link>
            <Link href="/cadastro" className="btn-ghost px-5">Criar conta</Link>
          </div>
        </div>
      )}

      {state === "locked" && (
        <div className="mt-8 w-full rounded-2xl border border-line bg-panel p-4 text-left">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode("code")}
              className={mode === "code" ? "btn-primary px-4" : "btn-ghost px-4"}
            >
              Código de indicação
            </button>
            <button
              type="button"
              onClick={() => setMode("password")}
              className={mode === "password" ? "btn-primary px-4" : "btn-ghost px-4"}
            >
              Senha especial
            </button>
          </div>
          <label className="mt-4 block text-sm font-medium">
            {mode === "code" ? "Seu código de indicação" : "Senha especial"}
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submit();
              }}
              placeholder={mode === "code" ? "TK-XXXX-XXXX" : "Digite a senha especial"}
              autoComplete="off"
              className="input mt-1 w-full"
            />
          </label>
          {error && <p className="mt-2 text-sm font-medium text-red-400">{error}</p>}
          <button
            type="button"
            disabled={submitting || !value.trim()}
            onClick={() => void submit()}
            className="btn-primary mt-4 w-full disabled:opacity-50"
          >
            {submitting ? "Liberando…" : "Liberar meu acesso"}
          </button>
          <p className="mt-3 text-center text-xs text-dim">
            Sem código ainda? Peça no Telegram e volte aqui.
          </p>
        </div>
      )}

      {state === "granted" && <p className="mt-8 text-sm text-dim">Acesso liberado! Entrando…</p>}
    </main>
  );
}
