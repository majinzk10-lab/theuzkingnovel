"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { ImageIcon, KeyRound, Languages, Loader2 } from "lucide-react";
import { useToast } from "./Toasts";
import { PROVIDER_LABEL, type Provider } from "@/lib/providers";

interface CredentialStatus {
  configured: boolean;
  hint: string | null;
  consent: boolean;
  dailyLimit: number | null;
  revoked: boolean;
}

interface JobRow {
  id: string;
  chapter_id?: string;
  status: string;
  provider?: string | null;
  image_provider?: string | null;
  error: string | null;
  created_at: string;
  novels: { title: string } | null;
  chapters: { number: number } | null;
}

/**
 * Aba Tradução: chaves NVIDIA do usuário (modelo automático),
 * consentimento, limite diário e revogação por chave. Tradução e imagens
 * são escolhas separadas: dá para traduzir com o Gemini e ilustrar com o
 * FLUX.2-klein-4B da NVIDIA (recomendado, inclusive +18) no mesmo trabalho.
 */

const PROVIDER_INFO: Record<Provider, { placeholder: string; detail: string }> = {
  nvidia: {
    placeholder: "Cole sua chave da NVIDIA API (nvapi-…)",
    detail:
      "A chave NVIDIA traduz os capítulos (Nemotron) e gera a capa (FLUX).",
  },
  gemini: {
    placeholder: "Cole sua chave da API do Gemini (AIza…)",
    detail:
      "Opcional: com a chave Gemini, o Gemma 4 grátis vira pista extra de tradução e acelera a fila. Capas e imagens usam a NVIDIA.",
  },
};

export const IMAGE_PROVIDER_LABEL: Record<Provider, string> = {
  nvidia: "FLUX (NVIDIA)",
  gemini: "Imagem do Gemini",
};

function CredentialForm({
  provider,
  status,
  keys = [],
  onChanged,
}: {
  provider: Provider;
  status: CredentialStatus | null;
  keys?: { id: string; provider: string; hint: string }[];
  onChanged: () => void;
}) {
  const toast = useToast();
  const [apiKey, setApiKey] = useState("");
  const [consent, setConsent] = useState(false);
  const [dailyLimit, setDailyLimit] = useState("");
  const [busy, setBusy] = useState(false);
  const label = PROVIDER_LABEL[provider];

  async function sessionToken() {
    const supabase = getBrowserSupabase();
    if (!supabase) return null;
    const { data: session } = await supabase.auth.getSession();
    return session.session?.access_token ?? null;
  }

  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    const token = await sessionToken();
    if (!token) return;
    setBusy(true);
    try {
      const res = await fetch("/api/credentials", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          provider,
          apiKey,
          consent,
          dailyLimit: dailyLimit ? Number(dailyLimit) : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao salvar a chave.");
      setApiKey("");
      toast(
        `Chave ${label} salva com segurança. Modelo automático, nada mais para configurar.`,
        "success",
      );
      onChanged();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao salvar.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id?: string) {
    const token = await sessionToken();
    if (!token) return;
    const res = await fetch("/api/credentials", {
      method: "DELETE",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ provider, id }),
    });
    if (res.ok) {
      toast(`Chave ${label} revogada. Nenhuma tradução nova usará essa API.`, "success");
      onChanged();
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface2/40 p-4">
      <h3 className="font-bold">Chave {label}</h3>
      <p className="mt-1 text-sm leading-relaxed text-dim">
        {PROVIDER_INFO[provider].detail} Só a chave — o modelo vai
        automaticamente no certo, criptografada e só mascarada na tela.
      </p>
      {keys.length > 0 ? (
        <div className="mt-3 space-y-2 text-sm">
          <p className="text-dim">
            {keys.length} chave(s) ativa(s) — ilimitadas, doando para a fila
            da comunidade:
          </p>
          {keys.map((k) => (
            <div key={k.id} className="flex flex-wrap items-center gap-3">
              <span className="rounded-full bg-emerald-500/15 text-emerald-300 px-3 py-1.5 font-medium">
                Chave ativa {k.hint}
              </span>
              <button
                onClick={() => revoke(k.id)}
                className="inline-flex items-center justify-center rounded-xl border border-red-500/60 px-4 py-1.5 text-sm font-semibold text-red-300 hover:bg-red-500/10"
              >
                Revogar esta
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-amber-300">Nenhuma chave {label} ativa.</p>
      )}
      <form onSubmit={saveKey} className="mt-4 space-y-3">
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={PROVIDER_INFO[provider].placeholder}
          required
          autoComplete="off"
          aria-label={`Chave ${label}`}
          className="input"
        />
        <input
          type="number"
          min={1}
          value={dailyLimit}
          onChange={(e) => setDailyLimit(e.target.value)}
          placeholder="Limite diário de capítulos (opcional)"
          aria-label={`Limite diário ${label}`}
          className="input"
        />
        <label className="flex items-start gap-3 text-sm text-ink/85">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            required
            className="mt-0.5 h-4 w-4"
          />
          Consinto com o uso da minha chave {label} nas minhas traduções
          e, como doação, nas de outras novels da fila da comunidade, até
          eu revogar. Entendo que o consumo/limite é da minha conta {label}.
        </label>
        <button disabled={busy} className="btn-primary">
          {busy
            ? "Salvando…"
            : keys.length > 0
              ? `Adicionar outra chave ${label}`
              : `Salvar chave ${label}`}
        </button>
      </form>
    </div>
  );
}

function ProviderSelector({
  label,
  icon,
  options,
  value,
  onChange,
  labels,
}: {
  label: string;
  icon: React.ReactNode;
  options: Provider[];
  value: Provider;
  onChange: (p: Provider) => void;
  labels: Record<Provider, string>;
}) {
  if (options.length === 0) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      <span className="flex items-center gap-1.5 text-sm font-medium">
        {icon}
        {label}
      </span>
      {options.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          aria-pressed={value === p}
          className={
            value === p
              ? "rounded-full bg-primary px-4 py-1.5 text-sm font-semibold text-white"
              : "rounded-full border border-line px-4 py-1.5 text-sm font-medium text-dim hover:text-ink"
          }
        >
          {labels[p]}
        </button>
      ))}
    </div>
  );
}

export function TranslationPanel() {
  const toast = useToast();
  const [statuses, setStatuses] = useState<Record<Provider, CredentialStatus | null>>({
    nvidia: null,
    gemini: null,
  });
  const [provider, setProvider] = useState<Provider>("nvidia");
  const [imageProvider, setImageProvider] = useState<Provider>("nvidia");
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [keys, setKeys] = useState<{ id: string; provider: string; hint: string }[]>([]);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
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
    if (res.ok) {
      const json = await res.json();
      if (json.providers) setStatuses(json.providers);
      if (json.keys) setKeys(json.keys);
    }
    const { data } = await supabase
      .from("translation_jobs")
      .select("id, chapter_id, status, provider, image_provider, error, created_at, novels(title), chapters(number)")
      .eq("user_id", session.session.user.id)
      .order("created_at", { ascending: true })
      .limit(300);
    const rows = (data ?? []) as unknown as JobRow[];
    const latestByChapter = new Map<string, JobRow>();
    for (const row of rows) latestByChapter.set(row.chapter_id ?? row.id, row);
    setJobs([...latestByChapter.values()]);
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

  const configuredProviders = (Object.keys(statuses) as Provider[]).filter(
    (p) => statuses[p]?.configured,
  );
  // Capítulos: sempre NVIDIA (Nemotron).
  const effectiveProvider: Provider = "nvidia";
  // Imagens: padrão FLUX (NVIDIA) quando há chave NVIDIA — inclusive +18.
  const effectiveImageProvider: Provider = configuredProviders.includes(imageProvider)
    ? imageProvider
    : configuredProviders.includes("nvidia")
      ? "nvidia"
      : (configuredProviders[0] ?? "nvidia");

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
        body: JSON.stringify({
          novelId: selectedNovel,
          provider: effectiveProvider,
          imageProvider: effectiveImageProvider,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao enfileirar a tradução.");
      toast(
        json.queued > 0
          ? `Tradução em segundo plano: ${json.queued} capítulo(s) na fila. Pode navegar e ler enquanto isso.`
          : json.alreadyQueued > 0
            ? `Já está na fila: ${json.alreadyQueued} capítulo(s) aguardando as máquinas.`
            : "Nenhum capítulo pendente de tradução.",
        "success",
      );
      if (json.warning) toast(json.warning, "error");
      if (json.translatorWoken === false && json.translatorWakeReason) {
        toast(
          "Na fila, mas as máquinas não acordaram na hora — ele roda no próximo horário. " +
            `Motivo: ${json.translatorWakeReason}`,
          "error",
        );
      }
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao traduzir.", "error");
      load();
    } finally {
      setEnqueueing(false);
    }
  }

  async function retryFailed(switchProvider = false) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    const res = await fetch("/api/translate/retry-failed", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        switchProvider
          ? { provider: effectiveProvider, imageProvider: effectiveImageProvider }
          : {},
      ),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast(json.error ?? "Falha ao recolocar na fila.", "error");
      return;
    }
    toast(
      json.requeued > 0
        ? `${json.requeued} capítulo(s) na fila${switchProvider ? ` com ${PROVIDER_LABEL[effectiveProvider]}` : ""}. Máquinas acordando…`
        : "Nenhum capítulo com erro.",
      "success",
    );
    load();
  }

  async function clearQueue() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    const res = await fetch("/api/translate/clear", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.session.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    toast(
      res.ok
        ? `Fila limpa: ${json.cleared ?? 0} trabalho(s) removidos. Pode começar de novo.`
        : (json.error ?? "Falha ao limpar a fila."),
      res.ok ? "success" : "error",
    );
    load();
  }

  if (loggedIn === false) {
    return (
      <div className="panel p-6 text-center">
        <p className="section-title">Entre para traduzir com sua chave</p>
        <p className="mt-2 text-sm leading-relaxed text-dim">
          Cada usuário cadastra só a própria chave NVIDIA: ela traduz os
          capítulos e gera a capa das obras. O modelo é automático.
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
          Passo 1 · Suas chaves
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          As máquinas traduzem os capítulos para português em segundo
          plano com as chaves NVIDIA — as suas primeiro, depois as doadas,
          revezando quando a NVIDIA limita. A chave também gera a capa da
          obra. As chaves ficam
          criptografadas, aparecem só mascaradas e nunca são usadas sem seu
          consentimento. Não compartilhe suas chaves em chats.
        </p>
        <details className="mt-4 rounded-xl border border-line bg-surface2 p-4">
          <summary className="cursor-pointer text-sm font-bold">
            Como gerar sua chave gratuita (NVIDIA e Gemini)
          </summary>
          <div className="mt-3 grid gap-4 text-sm leading-relaxed text-dim lg:grid-cols-2">
            <div>
              <p className="font-bold text-ink">Chave NVIDIA (traduz e gera a capa)</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                <li>
                  Abra{" "}
                  <a
                    href="https://build.nvidia.com"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-accent hover:underline"
                  >
                    build.nvidia.com
                  </a>{" "}
                  e entre ou crie sua conta NVIDIA (grátis).
                </li>
                <li>Escolha qualquer modelo e toque em “Get API Key”.</li>
                <li>Toque em “Generate Key” e copie a chave que começa com nvapi-.</li>
                <li>Volte aqui, cole a chave no campo NVIDIA e salve.</li>
                <li>Pode gerar várias chaves e cadastrar todas: elas revezam sozinhas.</li>
              </ol>
            </div>
            <div>
              <p className="font-bold text-ink">Chave Gemini (Gemma 4 grátis, pista extra)</p>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                <li>
                  Abra{" "}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-accent hover:underline"
                  >
                    aistudio.google.com/apikey
                  </a>{" "}
                  e entre com sua conta Google.
                </li>
                <li>Toque em “Create API key” (Criar chave de API).</li>
                <li>Copie a chave gerada.</li>
                <li>Volte aqui, cole a chave no campo Gemini e salve.</li>
              </ol>
            </div>
          </div>
          <p className="mt-3 text-xs">
            As chaves são gratuitas nos planos iniciais dos dois sites e ficam
            só suas: nunca cole sua chave em chats ou para outras pessoas.
          </p>
        </details>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <CredentialForm provider="nvidia" status={statuses.nvidia} keys={keys.filter((k) => k.provider === "nvidia")} onChanged={load} />
          <CredentialForm provider="gemini" status={statuses.gemini} keys={keys.filter((k) => k.provider === "gemini")} onChanged={load} />
        </div>
      </section>

      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <Languages className="h-5 w-5 text-accent" aria-hidden />
          Passo 2 · Escolher a obra e traduzir
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          Escolha a obra: os capítulos de texto pendentes entram na fila e
          são traduzidos em segundo plano. A tradução fica salva e aparece
          para todo mundo:
        </p>
        <ProviderSelector
          label="Traduzir com:"
          icon={<Languages className="h-4 w-4 text-accent" aria-hidden />}
          options={configuredProviders.filter((p) => p === "nvidia")}
          value={effectiveProvider}
          onChange={setProvider}
          labels={PROVIDER_LABEL}
        />
        {!configuredProviders.includes("nvidia") && (
          <p className="mt-3 text-sm text-amber-300">
            Cadastre uma chave NVIDIA no Passo 1 para traduzir.
          </p>
        )}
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
            disabled={enqueueing || !selectedNovel || !configuredProviders.includes("nvidia")}
            className="btn-primary shrink-0"
          >
            {enqueueing ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Languages className="h-4 w-4" aria-hidden />
            )}
            {enqueueing ? "Enfileirando…" : "Traduzir capítulos pendentes"}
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
        <h2 className="section-title">Sua fila</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          As máquinas traduzem os capítulos da fila em segundo plano.
          Aperte uma vez e pode fechar a página: a tradução continua e
          fica salva na obra.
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
                      "Aguardando as máquinas acordarem…"
                    ) : (
                      "Máquinas livres, fila vazia."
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
                  {(failed > 0 || queued > 0) && (
                    <div className="space-y-2">
                      {(() => {
                        const errors = jobs
                          .filter((j) => j.status === "failed" && j.error)
                          .map((j) => j.error as string);
                        const counts = new Map<string, number>();
                        for (const e of errors) counts.set(e, (counts.get(e) ?? 0) + 1);
                        const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
                        return top ? (
                          <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                            Motivo mais comum ({top[1]}x): {top[0]}
                          </p>
                        ) : null;
                      })()}
                      {failed > 0 && (
                        <button onClick={() => retryFailed(false)} className="btn-ghost text-sm">
                          Recolocar os com erro na fila
                        </button>
                      )}
                      {configuredProviders.length > 0 && (
                        <button onClick={() => retryFailed(true)} className="btn-primary text-sm">
                          Recolocar e acordar as máquinas
                        </button>
                      )}
                      <button onClick={clearQueue} className="btn-ghost text-sm text-red-300">
                        Limpar a fila e começar de novo
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
            <ul className="mt-4 max-h-96 space-y-2 overflow-auto text-sm">
              {[...jobs]
                .sort((a, b) => {
                  const rank = (j: JobRow) =>
                    j.status === "processing" ? 0 : j.status === "failed" ? 1 : j.status === "queued" ? 2 : 3;
                  return rank(a) - rank(b);
                })
                .slice(0, 60)
                .map((job) => (
                  <li key={job.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate">
                      {job.novels?.title ?? "Obra"} · capítulo {job.chapters?.number ?? "?"}
                      {job.provider ? ` · ${PROVIDER_LABEL[job.provider as Provider] ?? job.provider}` : ""}
                      {job.image_provider && job.image_provider !== job.provider
                        ? ` + imagens ${IMAGE_PROVIDER_LABEL[job.image_provider as Provider] ?? job.image_provider}`
                        : ""}
                      </span>
                      {job.error && job.status !== "published" && (
                        <span className="block truncate text-xs text-amber-300">
                          {job.status === "queued"
                            ? `Esperando: ${job.error}`
                            : job.error}
                        </span>
                      )}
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
