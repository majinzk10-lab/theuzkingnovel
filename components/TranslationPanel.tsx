"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

interface CredentialStatus {
  configured: boolean;
  hint: string | null;
  consent: boolean;
  dailyLimit: number | null;
  revoked: boolean;
}

interface JobRow {
  id: string;
  status: string;
  error: string | null;
  created_at: string;
  novels: { title: string } | null;
  chapters: { number: number } | null;
}

/**
 * Aba Tradução: só a chave NVIDIA (modelo automático), consentimento,
 * limite diário, revogação, fila do usuário e ranking completo.
 */
export function TranslationPanel() {
  const toast = useToast();
  const [status, setStatus] = useState<CredentialStatus | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [consent, setConsent] = useState(false);
  const [dailyLimit, setDailyLimit] = useState("");
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setLoggedIn(false);
      return;
    }
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      setLoggedIn(false);
      return;
    }
    setLoggedIn(true);
    const res = await fetch("/api/credentials", {
      headers: { Authorization: `Bearer ${session.session.access_token}` },
    });
    if (res.ok) setStatus(await res.json());
    const { data } = await supabase
      .from("translation_jobs")
      .select("id, status, error, created_at, novels(title), chapters(number)")
      .eq("user_id", session.session.user.id)
      .order("created_at", { ascending: false })
      .limit(20);
    setJobs((data ?? []) as unknown as JobRow[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    setBusy(true);
    try {
      const res = await fetch("/api/credentials", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({
          apiKey,
          consent,
          dailyLimit: dailyLimit ? Number(dailyLimit) : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao salvar a chave.");
      setApiKey("");
      toast("Chave NVIDIA salva com segurança. Modelo automático, nada mais para configurar.", "success");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao salvar.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    const res = await fetch("/api/credentials", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.session.access_token}` },
    });
    if (res.ok) {
      toast("Chave revogada. Nenhuma tradução nova usará sua API.", "success");
      load();
    }
  }

  const inputClass =
    "w-full rounded-lg bg-graphite-800 border border-white/10 px-3 py-2.5 text-sm outline-none focus:border-royal-purple";

  if (loggedIn === false) {
    return (
      <div className="rounded-2xl border border-white/10 bg-graphite-900 p-6 text-center">
        <p className="font-semibold">Entre para traduzir com sua chave NVIDIA</p>
        <p className="mt-2 text-sm text-white/60">
          Cada usuário cadastra só a própria chave. O modelo é automático:
          Nemotron 3.5 Lightning traduz e o FLUX.2-klein-4B gera as imagens,
          tudo no mesmo trabalho, em segundo plano.
        </p>
        <Link href="/entrar" className="mt-4 inline-block rounded-full bg-royal-purple px-5 py-2.5 font-semibold">
          Entrar
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-white/10 bg-graphite-900 p-5">
        <h2 className="font-bold">Sua chave NVIDIA</h2>
        <p className="mt-1 text-sm text-white/60">
          Só a chave — o modelo vai automaticamente no certo. A chave fica
          criptografada no servidor, aparece só mascarada e nunca é usada
          sem seu consentimento. Não compartilhe sua chave em chats.
        </p>
        {status?.configured ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="rounded-full bg-emerald-500/15 text-emerald-300 px-3 py-1.5 font-medium">
              Chave ativa {status.hint}
            </span>
            {status.dailyLimit ? (
              <span className="text-white/55">Limite: {status.dailyLimit} capítulo(s)/dia</span>
            ) : null}
            <button onClick={revoke} className="rounded-full border border-royal-red/60 text-red-300 px-4 py-1.5 font-semibold">
              Revogar chave
            </button>
          </div>
        ) : (
          <p className="mt-3 text-sm text-amber-300">Nenhuma chave ativa no momento.</p>
        )}

        <form onSubmit={saveKey} className="mt-5 space-y-3">
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Cole sua chave da NVIDIA API (nvapi-…)"
            required
            autoComplete="off"
            className={inputClass}
          />
          <input
            type="number"
            min={1}
            value={dailyLimit}
            onChange={(e) => setDailyLimit(e.target.value)}
            placeholder="Limite diário de capítulos (opcional)"
            className={inputClass}
          />
          <label className="flex items-start gap-3 text-sm text-white/75">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              required
              className="mt-0.5 h-4 w-4"
            />
            Consinto com o uso da minha chave NVIDIA nas traduções e imagens que
            eu pedir, até eu revogar. Entendo que o consumo/limite é da minha conta NVIDIA.
          </label>
          <button disabled={busy} className="rounded-lg bg-royal-purple px-5 py-2.5 font-semibold disabled:opacity-50">
            {busy ? "Salvando…" : "Salvar chave"}
          </button>
        </form>
      </section>

      <section className="rounded-2xl border border-white/10 bg-graphite-900 p-5">
        <h2 className="font-bold">Sua fila de tradução</h2>
        <p className="mt-1 text-sm text-white/60">
          A tradução roda em segundo plano: navegue e leia enquanto sua obra traduz.
        </p>
        {jobs.length === 0 ? (
          <p className="mt-3 text-sm text-white/55">Nenhum trabalho ainda.</p>
        ) : (
          <ul className="mt-4 space-y-2 text-sm">
            {jobs.map((job) => (
              <li key={job.id} className="flex items-baseline justify-between gap-3">
                <span className="truncate">
                  {job.novels?.title ?? "Obra"} · capítulo {job.chapters?.number ?? "?"}
                </span>
                <span className="shrink-0 text-xs text-white/55">{job.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
