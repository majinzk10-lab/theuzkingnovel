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
      .order("created_at", { ascending: true })
      .limit(300);
    setJobs((data ?? []) as unknown as JobRow[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Ao vivo: enquanto houver capítulo na fila ou traduzindo, atualiza a
  // cada 4 segundos para mostrar o tradutor trabalhando.
  const hasActive = jobs.some(
    (j) => j.status === "queued" || j.status === "processing",
  );
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(load, 4000);
    return () => clearInterval(timer);
  }, [hasActive, load]);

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
          <>
            {(() => {
              const processing = jobs.filter((j) => j.status === "processing");
              const queued = jobs.filter((j) => j.status === "queued").length;
              const done = jobs.filter((j) =>
                ["completed", "published"].includes(j.status),
              ).length;
              const failed = jobs.filter((j) => j.status === "failed").length;
              const total = jobs.length;
              return (
                <div className="mt-4 space-y-2">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {processing.length > 0 ? (
                      <>
                        <span className="relative flex h-2.5 w-2.5">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
                        </span>
                        Traduzindo agora: {processing[0].novels?.title ?? "Obra"} ·
                        capítulo {processing[0].chapters?.number ?? "?"}
                      </>
                    ) : queued > 0 ? (
                      "Aguardando o tradutor acordar…"
                    ) : (
                      "Tradutor livre."
                    )}
                  </p>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-royal-purple transition-all duration-700"
                      style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }}
                    />
                  </div>
                  <p className="text-xs text-white/55">
                    {done} de {total} capítulo(s) prontos · {queued} na fila
                    {failed > 0 ? ` · ${failed} com erro` : ""}
                    {hasActive ? " · atualizando ao vivo" : ""}
                  </p>
                </div>
              );
            })()}
            <ul className="mt-4 max-h-96 space-y-2 overflow-auto text-sm">
              {[...jobs]
                .sort((a, b) => {
                  const rank = (j: JobRow) =>
                    j.status === "processing" ? 0 : j.status === "queued" ? 1 : 2;
                  return rank(a) - rank(b);
                })
                .slice(0, 60)
                .map((job) => (
                  <li key={job.id} className="flex items-baseline justify-between gap-3">
                    <span className="truncate">
                      {job.novels?.title ?? "Obra"} · capítulo {job.chapters?.number ?? "?"}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                        job.status === "processing"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : job.status === "queued"
                            ? "bg-amber-500/15 text-amber-300"
                            : job.status === "failed"
                              ? "bg-red-500/15 text-red-300"
                              : "bg-white/10 text-white/60"
                      }`}
                    >
                      {job.status === "processing"
                        ? "Traduzindo…"
                        : job.status === "queued"
                          ? "Na fila"
                          : job.status === "failed"
                            ? "Erro"
                            : job.status === "paused"
                              ? "Pausado"
                              : "Pronto"}
                    </span>
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
