"use client";

import { useCallback, useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

interface InviteCode {
  id: string;
  code: string;
  label: string | null;
  max_uses: number | null;
  used_count: number;
  active: boolean;
}

interface SiteUser {
  id: string;
  username: string;
  display_name: string | null;
  role: string;
  access_granted: boolean;
}

/**
 * Gestão do site privado (só admin): códigos de indicação para mandar aos
 * amigos, senha especial e liberação manual de contas.
 */
export function AdminAccessPanel() {
  const toast = useToast();
  const [codes, setCodes] = useState<InviteCode[]>([]);
  const [users, setUsers] = useState<SiteUser[]>([]);
  const [passwordSet, setPasswordSet] = useState(false);
  const [label, setLabel] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (body?: Record<string, unknown>) => {
    const supabase = getBrowserSupabase();
    const { data } = (await supabase?.auth.getSession()) ?? { data: null };
    if (!data?.session) return null;
    const res = await fetch("/api/admin/access", {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${data.session.access_token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    return (await res?.json().catch(() => null)) as Record<string, unknown> | null;
  }, []);

  const load = useCallback(async () => {
    const json = await call();
    if (!json) return;
    setCodes((json.codes as InviteCode[]) ?? []);
    setUsers((json.users as SiteUser[]) ?? []);
    setPasswordSet(Boolean(json.passwordSet));
  }, [call]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(body: Record<string, unknown>, okMessage: string) {
    if (busy) return;
    setBusy(true);
    const json = await call(body);
    setBusy(false);
    if (json && !json.error) {
      toast(okMessage);
      await load();
    } else {
      toast((json?.error as string) ?? "Não consegui fazer isso agora.");
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-panel p-4">
      <h2 className="text-base font-bold">Acesso ao site (privado)</h2>
      <p className="mt-1 text-sm text-dim">
        Quem não tem acesso fica travado na tela de acesso, sem ver o site.
        Mande um código de indicação (ou a senha especial) para quem pedir no
        seu Telegram. A liberação é uma vez só e fica salva na conta da pessoa.
      </p>

      <h3 className="mt-4 text-sm font-bold">Códigos de indicação</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Para quem é (opcional)"
          className="input min-w-40 flex-1"
        />
        <input
          value={maxUses}
          onChange={(e) => setMaxUses(e.target.value.replace(/\D/g, ""))}
          placeholder="Usos (vazio = sem limite)"
          inputMode="numeric"
          className="input w-44"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void act(
              { action: "createCode", label, maxUses: maxUses ? Number(maxUses) : null },
              "Código criado.",
            ).then(() => {
              setLabel("");
              setMaxUses("");
            })
          }
          className="btn-primary px-4 disabled:opacity-50"
        >
          Criar código
        </button>
      </div>
      <ul className="mt-3 space-y-2">
        {codes.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm"
          >
            <span className="font-mono font-bold">{c.code}</span>
            {c.label && <span className="text-dim">({c.label})</span>}
            <span className="text-dim">
              {c.used_count} uso(s){c.max_uses ? ` de ${c.max_uses}` : ""}
            </span>
            <span className={c.active ? "text-emerald-300" : "text-red-400"}>
              {c.active ? "ativo" : "desativado"}
            </span>
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void act({ action: "toggleCode", codeId: c.id, active: !c.active }, c.active ? "Código desativado." : "Código ativado.")}
                className="btn-ghost px-3 py-1 text-xs disabled:opacity-50"
              >
                {c.active ? "Desativar" : "Ativar"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void act({ action: "deleteCode", codeId: c.id }, "Código apagado.")}
                className="px-2 py-1 text-xs font-medium text-red-400 disabled:opacity-50"
              >
                Apagar
              </button>
            </span>
          </li>
        ))}
        {codes.length === 0 && <li className="text-sm text-dim">Nenhum código criado ainda.</li>}
      </ul>

      <h3 className="mt-5 text-sm font-bold">Senha especial</h3>
      <p className="mt-1 text-sm text-dim">
        {passwordSet
          ? "Uma senha especial está ativa. Quem souber ela libera o acesso na hora."
          : "Nenhuma senha especial definida. Defina uma para liberar o acesso sem código."}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Nova senha especial"
          autoComplete="off"
          className="input min-w-40 flex-1"
        />
        <button
          type="button"
          disabled={busy || password.length < 4}
          onClick={() => void act({ action: "setPassword", password }, "Senha especial salva.").then(() => setPassword(""))}
          className="btn-primary px-4 disabled:opacity-50"
        >
          Salvar senha
        </button>
        {passwordSet && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void act({ action: "removePassword" }, "Senha especial removida.")}
            className="px-2 py-1 text-sm font-medium text-red-400 disabled:opacity-50"
          >
            Remover
          </button>
        )}
      </div>

      <h3 className="mt-5 text-sm font-bold">Contas</h3>
      <ul className="mt-2 space-y-2">
        {users.map((u) => (
          <li
            key={u.id}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2 text-sm"
          >
            <span className="font-semibold">{u.display_name || u.username}</span>
            <span className="text-dim">@{u.username}</span>
            {u.role === "admin" ? (
              <span className="text-violet-300">admin</span>
            ) : (
              <span className={u.access_granted ? "text-emerald-300" : "text-amber-300"}>
                {u.access_granted ? "com acesso" : "sem acesso"}
              </span>
            )}
            {u.role !== "admin" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(
                    { action: "setAccess", userId: u.id, granted: !u.access_granted },
                    u.access_granted ? "Acesso removido." : "Acesso liberado.",
                  )
                }
                className="btn-ghost ml-auto px-3 py-1 text-xs disabled:opacity-50"
              >
                {u.access_granted ? "Remover acesso" : "Liberar acesso"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
