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
 * Aba Tradução: a tradução dos capítulos é feita pelo Muse, depois
 * da aprovação do admin. Aqui fica só a chave NVIDIA do usuário,
 * usada para gerar a capa das obras com IA.
 */

const PROVIDER_INFO: Record<Provider, { placeholder: string; detail: string }> = {
  nvidia: {
    placeholder: "Cole sua chave da NVIDIA API (nvapi-…)",
    detail:
      "A chave NVIDIA gera a capa das obras com IA (FLUX). A tradução dos capítulos é feita pelo Muse.",
  },
  gemini: {
    placeholder: "Cole sua chave da API do Gemini (AIza…)",
    detail:
      "A chave Gemini não é mais usada no site.",
  },
  aihorde: {
    placeholder: "Cole sua chave do AI Horde",
    detail:
      "A chave do AI Horde (gratuita) melhora a prioridade das imagens anime das cenas na fila do gerador. Sem chave também funciona, só demora mais.",
  },
  kaggle: {
    placeholder: "Endereço do notebook (só admin, em Ajustes)",
    detail:
      "O endereço do notebook Kaggle do admin fica em Ajustes, só no login dele.",
  },
};

export const IMAGE_PROVIDER_LABEL: Record<Provider, string> = {
  nvidia: "FLUX (NVIDIA)",
  gemini: "Imagem do Gemini",
  aihorde: "Animagine XL (AI Horde)",
  kaggle: "Animagine XL (Kaggle)",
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
      toast(`Chave ${label} revogada. Nenhuma capa nova usará essa chave.`, "success");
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
            {keys.length} chave(s) ativa(s) — para gerar capas com IA no
            site:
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
          placeholder="Limite diário de uso (opcional)"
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
          Consinto com o uso da minha chave {label} para{" "}
          {provider === "aihorde"
            ? "gerar as imagens anime das cenas"
            : "gerar capas com IA"}{" "}
          no site — nas minhas obras e, como doação, nas obras de
          outras pessoas — até eu revogar. Entendo que o consumo/limite é
          da minha conta {label}.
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

export function TranslationPanel() {
  const [statuses, setStatuses] = useState<Record<Provider, CredentialStatus | null>>({
    nvidia: null,
    gemini: null,
    aihorde: null,
    kaggle: null,
  });
  const [keys, setKeys] = useState<{ id: string; provider: string; hint: string }[]>([]);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);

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
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loggedIn === false) {
    return (
      <div className="panel p-6 text-center">
        <p className="section-title">Entre para cadastrar sua chave</p>
        <p className="mt-2 text-sm leading-relaxed text-dim">
          A tradução dos capítulos é feita pelo Muse, depois da aprovação
          do admin. Sua chave NVIDIA aqui serve para gerar a capa das obras
          com IA.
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
          <Languages className="h-5 w-5 text-accent" aria-hidden />
          Como funciona a tradução
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          A tradução automática por máquinas foi desativada. Agora quem
          traduz é o <strong>Muse</strong>: depois que o admin aprova a
          tradução da obra, os capítulos são traduzidos e publicados já em
          português, e podem trazer imagens das cenas. Enquanto a tradução
          não é
          aprovada ou não fica pronta, leia o capítulo no original com o{" "}
          <strong>tradutor do navegador</strong> (botão dentro do capítulo).
        </p>
      </section>

      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-accent" aria-hidden />
          Sua chave NVIDIA (para gerar capas com IA)
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          A chave NVIDIA gera a capa da sua obra com IA (botão embaixo da
          capa, na página da obra). Ela fica criptografada, aparece só
          mascarada e nunca é usada sem seu consentimento. Não compartilhe
          suas chaves em chats.
        </p>
        <details className="mt-4 rounded-xl border border-line bg-surface2 p-4">
          <summary className="cursor-pointer text-sm font-bold">
            Como gerar sua chave gratuita da NVIDIA
          </summary>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-dim">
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
          </ol>
          <p className="mt-3 text-xs">
            A chave é gratuita no plano inicial e fica só sua: nunca cole sua
            chave em chats ou para outras pessoas.
          </p>
        </details>
        <div className="mt-4">
          <CredentialForm provider="nvidia" status={statuses.nvidia} keys={keys.filter((k) => k.provider === "nvidia")} onChanged={load} />
        </div>
      </section>

      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <ImageIcon className="h-5 w-5 text-accent" aria-hidden />
          Sua chave do AI Horde (imagens anime das cenas)
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          As imagens das cenas são geradas pelo Animagine XL, um gerador
          gratuito especialista em anime que trabalha por fila. Sem chave
          funciona, mas a fila é lenta; com sua chave gratuita do AI
          Horde, seus pedidos ganham prioridade e as imagens ficam
          prontas bem mais rápido. A chave fica criptografada e aparece
          só mascarada.
        </p>
        <details className="mt-4 rounded-xl border border-line bg-surface2 p-4">
          <summary className="cursor-pointer text-sm font-bold">
            Como gerar sua chave gratuita do AI Horde
          </summary>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-dim">
            <li>
              Abra{" "}
              <a
                href="https://aihorde.net"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-accent hover:underline"
              >
                aihorde.net
              </a>{" "}
              e toque em “Register” para criar sua conta gratuita.
            </li>
            <li>Depois de entrar, abra seu perfil (seu nome de usuário).</li>
            <li>Copie a “API Key” que aparece no perfil.</li>
            <li>Volte aqui, cole a chave no campo AI Horde e salve.</li>
          </ol>
          <p className="mt-3 text-xs">
            A conta e a chave são gratuitas e ficam só suas: nunca cole sua
            chave em chats ou para outras pessoas.
          </p>
        </details>
        <div className="mt-4">
          <CredentialForm provider="aihorde" status={statuses.aihorde} keys={keys.filter((k) => k.provider === "aihorde")} onChanged={load} />
        </div>
      </section>
    </div>
  );
}
