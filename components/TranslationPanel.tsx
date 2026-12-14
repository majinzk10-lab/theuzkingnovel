"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { KeyRound, Languages, Loader2 } from "lucide-react";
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
  const [novels, setNovels] = useState<{ id: string; title: string }[]>([]);
  const [selectedNovel, setSelectedNovel] = useState("");
  const [enqueueing, setEnqueueing] = useState(false);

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
    const { data: novelRows } = await supabase
      .from("novels")
      .select("id, title")
      .eq("published", true)
      .order("updated_at", { ascending: false })
      .limit(100);
    setNovels((novelRows ?? []) as { id: string; title: string }[]);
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

  async function enqueueSelected() {
    const supabase = getBrowserSupabase();
    if (!supabase || !selectedNovel) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    setEnqueueing(true);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({ novelId: selectedNovel }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao enfileirar a tradução.");
      toast(
        json.queued > 0
          ? `Tradução em segundo plano: ${json.queued} capítulo(s) na fila. Pode navegar e ler enquanto isso.`
          : json.alreadyQueued > 0
            ? `Já está na fila: ${json.alreadyQueued} capítulo(s) aguardando o tradutor.`
            : "Nenhum capítulo pendente de tradução.",
        "success",
      );
      if (json.warning) toast(json.warning, "error");
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao traduzir.", "error");
    } finally {
      setEnqueueing(false);
    }
  }

  const inputClass = "input";

  if (loggedIn === false) {
    return (
      <div className="panel p-6 text-center">
        <p className="section-title">Entre para traduzir com sua chave NVIDIA</p>
        <p className="mt-2 text-sm leading-relaxed text-dim">
          Cada usuário cadastra só a própria chave. O modelo é automático:
          Nemotron 3.5 Lightning traduz e o FLUX.2-klein-4B gera as imagens,
          tudo no mesmo trabalho, em segundo plano.
        </p>
        <Link href="/entrar" className="btn-primary mt-4">
          Entrar
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-accent" aria-hidden />
          Passo 1 · Sua chave NVIDIA
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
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
              <span className="text-dim">Limite: {status.dailyLimit} capítulo(s)/dia</span>
            ) : null}
            <button onClick={revoke} className="inline-flex items-center justify-center rounded-xl border border-red-500/60 px-4 py-1.5 text-sm font-semibold text-red-300 hover:bg-red-500/10">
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
          <label className="flex items-start gap-3 text-sm text-ink/85">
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
          <button disabled={busy} className="btn-primary">
            {busy ? "Salvando…" : status?.configured ? "Trocar chave" : "Salvar chave"}
          </button>
        </form>
      </section>

      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <Languages className="h-5 w-5 text-accent" aria-hidden />
          Passo 2 · Escolher a obra e traduzir tudo
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          Todos os capítulos pendentes entram na fila e são traduzidos em
          sequência, com imagens no mesmo trabalho.
        </p>
        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <select
            value={selectedNovel}
            onChange={(e) => setSelectedNovel(e.target.value)}
            aria-label="Obra para traduzir"
            className="input flex-1"
          >
            <option value="">Escolha uma obra…</option>
            {novels.map((novel) => (
              <option key={novel.id} value={novel.id}>
                {novel.title}
              </option>
            ))}
          </select>
          <button
            onClick={enqueueSelected}
            disabled={enqueueing || !selectedNovel}
            className="btn-primary shrink-0"
          >
            {enqueueing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Languages className="h-4 w-4" aria-hidden />
            )}
            {enqueueing ? "Enfileirando…" : "Traduzir tudo em segundo plano"}
          </button>
        </div>
        {novels.length === 0 && (
          <p className="mt-3 text-sm text-dim">
            Nenhuma obra publicada ainda.{" "}
            <Link href="/adicionar" className="font-semibold text-accent hover:underline">
              Adicione uma pelo EPUB
            </Link>
            .
          </p>
        )}
      </section>

      <section className="panel p-4 sm:p-5">
        <h2 className="section-title">Sua fila de tradução</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          A tradução roda em segundo plano: navegue e leia enquanto sua obra traduz.
        </p>
        {jobs.length > 0 && (
          <div className="mt-4 grid grid-cols-4 gap-2 text-center">
            {[
              {
                label: "Prontos",
                value: jobs.filter((j) => ["completed", "published"].includes(j.status)).length,
              },
              { label: "Traduzindo", value: jobs.filter((j) => j.status === "processing").length },
              { label: "Na fila", value: jobs.filter((j) => j.status === "queued").length },
              { label: "Com erro", value: jobs.filter((j) => j.status === "failed").length },
            ].map((counter) => (
              <div key={counter.label} className="rounded-xl border border-line bg-surface2 px-2 py-3">
                <p className="text-lg font-black leading-none">{counter.value}</p>
                <p className="mt-1 text-[11px] font-medium text-dim">{counter.label}</p>
              </div>
            ))}
          </div>
        )}
        {jobs.length === 0 ? (
          <p className="mt-3 text-sm text-dim">Nenhum trabalho ainda. Escolha uma obra no Passo 2 para começar.</p>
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
                  <div className="h-2 overflow-hidden rounded-full bg-surface2">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-700"
                      style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }}
                    />
                  </div>
                  <p className="text-xs text-dim">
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
                              : "bg-surface2 text-dim"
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
