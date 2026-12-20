"use client";

import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

/**
 * Gerador de imagens na GPU do Kaggle do admin (só aparece para o
 * admin, em Ajustes). O endereço do notebook fica guardado
 * criptografado no servidor e nunca volta para a tela — aqui só
 * aparece a máscara e se o notebook está respondendo.
 */
export function KaggleImagesPanel() {
  const toast = useToast();
  const [endpoint, setEndpoint] = useState("");
  const [savedEndpoint, setSavedEndpoint] = useState<string | null>(null);
  const [configured, setConfigured] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chatEndpoint, setChatEndpoint] = useState("");
  const [chatConfigured, setChatConfigured] = useState(false);
  const [chatHint, setChatHint] = useState<string | null>(null);
  const [chatSaved, setChatSaved] = useState<string | null>(null);
  const [chatConnected, setChatConnected] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  const token = useCallback(async () => {
    const supabase = getBrowserSupabase();
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }, []);

  const load = useCallback(async () => {
    const t = await token();
    if (!t) return;
    const res = await fetch("/api/kaggle-images", {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!res.ok) return;
    const json = await res.json().catch(() => ({}));
    setConfigured(Boolean(json.configured));
    setHint(json.hint ?? null);
    setSavedEndpoint(json.endpoint ?? null);
    // O teste que vale é o do navegador (o túnel pode bloquear o
    // servidor): se o servidor já confirmou, ótimo; senão, testa
    // direto daqui.
    if (json.connected) {
      setConnected(true);
    } else if (json.endpoint) {
      try {
        const health = await fetch(`${json.endpoint}/health`);
        const hj = await health.json().catch(() => ({}));
        setConnected(Boolean(health.ok && hj.ready));
      } catch {
        setConnected(false);
      }
    } else {
      setConnected(false);
    }
    const chatRes = await fetch("/api/kaggle-images?kind=chat", {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (chatRes.ok) {
      const cj = await chatRes.json().catch(() => ({}));
      setChatConfigured(Boolean(cj.configured));
      setChatHint(cj.hint ?? null);
      setChatSaved(cj.endpoint ?? null);
      if (cj.endpoint) {
        try {
          const tags = await fetch(`${cj.endpoint}/api/tags`);
          setChatConnected(tags.ok);
        } catch {
          setChatConnected(false);
        }
      } else {
        setChatConnected(false);
      }
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const t = await token();
    if (!t) return;
    setBusy(true);
    try {
      const res = await fetch("/api/kaggle-images", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
        body: JSON.stringify({ endpoint }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao salvar o endereço.");
      setEndpoint("");
      toast(
        "Endereço salvo! As imagens das cenas agora geram na sua GPU do Kaggle quando você apertar o botão.",
        "success",
      );
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao salvar.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    if (!savedEndpoint) return;
    setBusy(true);
    try {
      // Teste pelo servidor: o túnel pode bloquear o navegador
      // (tela de aviso do Pinggy), mas o servidor confirma a GPU.
      const t = await token();
      if (!t) throw new Error("sem sessão");
      const res = await fetch("/api/kaggle-images", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
        body: JSON.stringify({ action: "test" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error("O gerador respondeu, mas ainda não está pronto.");
      }
      toast("Conectado! Gerador de imagens pronto na sua GPU.", "success");
      setConnected(true);
    } catch {
      toast(
        "Não consegui falar com a GPU. Confira se a máquina está ligada e se o endereço salvo é o da sessão atual.",
        "error",
      );
      setConnected(false);
    } finally {
      setBusy(false);
    }
  }

  async function saveChat(e: React.FormEvent) {
    e.preventDefault();
    const t = await token();
    if (!t) return;
    setChatBusy(true);
    try {
      const res = await fetch("/api/kaggle-images", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
        body: JSON.stringify({ endpoint: chatEndpoint, kind: "chat" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao salvar o endereço do texto.");
      setChatEndpoint("");
      toast("Endereço do texto salvo! A tradução na sua GPU já pode ser usada nas obras.", "success");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao salvar.", "error");
    } finally {
      setChatBusy(false);
    }
  }

  async function testChat() {
    if (!chatSaved) return;
    setChatBusy(true);
    try {
      const res = await fetch(`${chatSaved}/api/tags`);
      if (!res.ok) throw new Error("sem resposta");
      toast("Conectado! IA de texto pronta na sua GPU.", "success");
      setChatConnected(true);
    } catch {
      toast(
        "Não consegui falar com o notebook. Confira se ele está ligado, se a célula do texto está rodando e se o endereço salvo é o da sessão atual.",
        "error",
      );
      setChatConnected(false);
    } finally {
      setChatBusy(false);
    }
  }

  async function remove() {
    const t = await token();
    if (!t) return;
    const res = await fetch("/api/kaggle-images", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${t}` },
    });
    if (res.ok) {
      toast("Endereço do Kaggle removido. As imagens voltam para a fila do gerador anime.", "success");
      await load();
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface2/40 p-4">
      <h3 className="font-bold">Imagens na minha GPU (Kaggle)</h3>
      <p className="mt-1 text-sm leading-relaxed text-dim">
        Com o notebook ligado, as imagens das cenas geram na sua GPU
        (Animagine XL), sem fila — só no seu login. O endereço fica
        guardado criptografado e não aparece para mais ninguém. A cada
        sessão nova do Kaggle, cole o endereço novo aqui.
      </p>
      {configured ? (
        <p className="mt-3 text-sm">
          <span
            className={
              connected
                ? "rounded-full bg-emerald-500/15 text-emerald-300 px-3 py-1.5 font-medium"
                : "rounded-full bg-amber-500/15 text-amber-300 px-3 py-1.5 font-medium"
            }
          >
            {connected ? "Notebook conectado" : "Notebook desligado ou endereço antigo"} · {hint}
          </span>
        </p>
      ) : (
        <p className="mt-3 text-sm text-amber-300">
          Nenhum endereço salvo — as imagens usam a fila do gerador anime.
        </p>
      )}
      <form onSubmit={save} className="mt-4 space-y-3">
        <input
          type="text"
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          placeholder="Cole o endereço trycloudflare das imagens do notebook"
          required
          autoComplete="off"
          aria-label="Endereço das imagens do Kaggle"
          className="input"
        />
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} className="btn-primary">
            {busy ? "Testando…" : "Salvar e testar"}
          </button>
          {configured && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={test}
                className="inline-flex items-center justify-center rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface2"
              >
                Testar conexão
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={remove}
                className="inline-flex items-center justify-center rounded-xl border border-red-500/60 px-4 py-2 text-sm font-semibold text-red-300 hover:bg-red-500/10"
              >
                Remover
              </button>
            </>
          )}
        </div>
      </form>
      <div className="mt-5 border-t border-line pt-4">
        <h3 className="font-bold">Tradução na minha GPU (Kaggle)</h3>
        <p className="mt-1 text-sm leading-relaxed text-dim">
          Com o endereço do texto salvo, o botão "Traduzir com minha GPU"
          aparece nas obras (só no seu login) e sua IA do notebook
          traduz os capítulos fielmente, com amostra para você aprovar.
          É o segundo endereço trycloudflare, o da célula do texto.
        </p>
        {chatConfigured ? (
          <p className="mt-3 text-sm">
            <span
              className={
                chatConnected
                  ? "rounded-full bg-emerald-500/15 text-emerald-300 px-3 py-1.5 font-medium"
                  : "rounded-full bg-amber-500/15 text-amber-300 px-3 py-1.5 font-medium"
              }
            >
              {chatConnected ? "Texto conectado" : "Texto desligado ou endereço antigo"} · {chatHint}
            </span>
          </p>
        ) : (
          <p className="mt-3 text-sm text-amber-300">
            Nenhum endereço do texto salvo — a tradução na GPU fica desligada.
          </p>
        )}
        <form onSubmit={saveChat} className="mt-4 space-y-3">
          <input
            type="text"
            value={chatEndpoint}
            onChange={(e) => setChatEndpoint(e.target.value)}
            placeholder="Cole o endereço trycloudflare do texto do notebook"
            required
            autoComplete="off"
            aria-label="Endereço do texto do Kaggle"
            className="input"
          />
          <div className="flex flex-wrap gap-2">
            <button disabled={chatBusy} className="btn-primary">
              {chatBusy ? "Testando…" : "Salvar e testar"}
            </button>
            {chatConfigured && (
              <button
                type="button"
                disabled={chatBusy}
                onClick={testChat}
                className="inline-flex items-center justify-center rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface2"
              >
                Testar conexão
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
