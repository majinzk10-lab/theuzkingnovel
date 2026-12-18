"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BarChart3, Bell, BookMarked, CopyX, Heart, Languages } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { GuideSteps } from "./GuideSteps";
import { AdminAccessPanel } from "./AdminAccessPanel";
import { KaggleImagesPanel } from "./KaggleImagesPanel";
import { useToast } from "./Toasts";

interface Stats {
  favorites: number;
  reading: number;
  translatedChapters: number;
  translatedChars: number;
}

interface NotificationRow {
  id: string;
  title: string;
  body: string | null;
  created_at: string;
}

/** Ajustes da conta: perfil, confirmação +18 e atalhos. */
export function SettingsPanel() {
  const toast = useToast();
  const [email, setEmail] = useState<string | null>(null);
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [adultConfirmed, setAdultConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [deduping, setDeduping] = useState(false);
  const [myNovels, setMyNovels] = useState<
    { id: string; title: string; published: boolean; translation_status: string }[]
  >([]);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    (async () => {
      const supabase = getBrowserSupabase();
      if (!supabase) return;
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return;
      const res = await fetch("/api/my-novels", {
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });
      if (!res.ok) return;
      const json = await res.json();
      setMyNovels(json.novels ?? []);
      setIsAdminUser(Boolean(json.isAdmin));
      setPendingCount(json.pendingCount ?? 0);
    })();
  }, []);

  async function removeDuplicates() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) return;
    setDeduping(true);
    try {
      const res = await fetch("/api/novels/dedupe", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao remover duplicadas.");
      toast(
        json.removed > 0
          ? `${json.removed} obra(s) duplicada(s) removida(s). Ficou a melhor cópia de cada nome.`
          : "Nenhuma obra duplicada encontrada.",
        "success",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao remover duplicadas.", "error");
    } finally {
      setDeduping(false);
    }
  }

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setEmail(userData.user.email ?? null);
      const { data: profile } = await supabase
        .from("my_profile")
        .select("username, display_name, is_adult_confirmed")
        .maybeSingle();
      if (profile) {
        setUsername(profile.username ?? "");
        setDisplayName(profile.display_name ?? "");
        setAdultConfirmed(Boolean(profile.is_adult_confirmed));
      }
      const userId = userData.user.id;
      const [fav, hist, contrib, notif] = await Promise.all([
        supabase
          .from("favorites")
          .select("novel_id", { count: "exact", head: true })
          .eq("user_id", userId),
        supabase
          .from("reading_history")
          .select("novel_id", { count: "exact", head: true })
          .eq("user_id", userId),
        supabase
          .from("contributions")
          .select("chapters_count, chars_count")
          .eq("user_id", userId),
        supabase
          .from("notifications")
          .select("id, title, body, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(10),
      ]);
      setStats({
        favorites: fav.count ?? 0,
        reading: hist.count ?? 0,
        translatedChapters: (contrib.data ?? []).reduce(
          (sum, row) => sum + (row.chapters_count ?? 0),
          0,
        ),
        translatedChars: (contrib.data ?? []).reduce(
          (sum, row) => sum + (row.chars_count ?? 0),
          0,
        ),
      });
      setNotifications((notif.data ?? []) as NotificationRow[]);
    })();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    setBusy(true);
    const { error } = await supabase
      .from("profiles")
      .update({
        username: username.trim(),
        display_name: displayName.trim() || null,
        is_adult_confirmed: adultConfirmed,
      })
      .eq("id", userData.user.id);
    setBusy(false);
    toast(error ? error.message : "Ajustes salvos.", error ? "error" : "success");
  }

  const inputClass = "input";

  if (!email) {
    return (
      <div className="panel p-6 text-center">
        <p className="section-title">Entre para ver seus ajustes</p>
        <Link href="/entrar" className="btn-primary mt-4">
          Entrar
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={save} className="panel space-y-3 p-4 sm:p-5">
        <h2 className="section-title">Perfil</h2>
        <p className="text-sm text-dim">{email}</p>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Nome de usuário" className={inputClass} />
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Nome de exibição" className={inputClass} />
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={adultConfirmed}
            onChange={(e) => setAdultConfirmed(e.target.checked)}
            className="h-4 w-4"
          />
          Confirmo que tenho 18 anos ou mais (libera a categoria +18)
        </label>
        <button disabled={busy} className="btn-primary">
          {busy ? "Salvando…" : "Salvar ajustes"}
        </button>
      </form>

      <section className="panel p-4 sm:p-5" aria-label="Suas estatísticas">
        <h2 className="section-title flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-accent" aria-hidden />
          Suas estatísticas
        </h2>
        {stats === null ? (
          <p className="mt-2 text-sm text-dim">Carregando…</p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {[
              { label: "Favoritos", value: stats.favorites, Icon: Heart },
              { label: "Obras em leitura", value: stats.reading, Icon: BookMarked },
              { label: "Capítulos traduzidos", value: stats.translatedChapters, Icon: Languages },
              {
                label: "Caracteres traduzidos",
                value: stats.translatedChars.toLocaleString("pt-BR"),
                Icon: BarChart3,
              },
            ].map(({ label, value, Icon }) => (
              <div key={label} className="rounded-xl border border-line bg-surface2 px-2 py-3">
                <Icon className="mx-auto h-4 w-4 text-accent" aria-hidden />
                <p className="mt-1.5 text-lg font-black leading-none">{value}</p>
                <p className="mt-1 text-[11px] font-medium text-dim">{label}</p>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs text-dim">
          Suas contribuições de tradução aparecem no ranking só com números e
          no crédito embaixo da descrição de cada obra.
        </p>
      </section>

      <section className="panel p-4 sm:p-5" aria-label="Notificações">
        <h2 className="section-title flex items-center gap-2">
          <Bell className="h-5 w-5 text-accent" aria-hidden />
          Notificações
        </h2>
        {notifications.length === 0 ? (
          <p className="mt-2 text-sm text-dim">Nenhuma notificação por aqui ainda.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line/70">
            {notifications.map((n) => (
              <li key={n.id} className="py-2.5">
                <p className="text-sm font-medium">{n.title}</p>
                {n.body && <p className="mt-0.5 text-sm text-dim">{n.body}</p>}
                <p className="mt-0.5 text-xs text-dim">
                  {new Date(n.created_at).toLocaleDateString("pt-BR")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel p-4 sm:p-5" aria-label="Catálogo">
        <h2 className="section-title flex items-center gap-2">
          <CopyX className="h-5 w-5 text-accent2" /> Catálogo
        </h2>
        <p className="mt-1 text-sm text-dim">
          Obras com o mesmo nome: fica a melhor cópia (mais capítulos
          traduzidos) e as outras são removidas.
        </p>
        <button
          onClick={removeDuplicates}
          disabled={deduping}
          className="btn-primary mt-3 disabled:opacity-50"
        >
          {deduping ? "Removendo…" : "Remover obras duplicadas"}
        </button>
      </section>

      {isAdminUser && <AdminAccessPanel />}

      {isAdminUser && (
        <section className="panel p-4 sm:p-5" aria-label="Imagens na GPU do Kaggle">
          <KaggleImagesPanel />
        </section>
      )}

      <section className="panel p-4 sm:p-5" aria-label="Minhas obras">
        <h2 className="section-title">Minhas obras</h2>
        {isAdminUser && (
          <Link href="/admin/revisao" className="btn-primary mt-3 inline-flex px-5">
            Solicitações de tradução{pendingCount > 0 ? ` (${pendingCount} aguardando)` : ""}
          </Link>
        )}
        {myNovels.length === 0 ? (
          <p className="mt-2 text-sm text-ink/70">
            Você ainda não adicionou nenhuma obra.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {myNovels.map((n) => (
              <li key={n.id} className="flex items-center justify-between gap-3">
                <Link href={`/obra/${n.id}`} className="min-w-0 truncate text-sm font-medium hover:underline">
                  {n.title}
                </Link>
                <span
                  className={
                    n.translation_status === "approved"
                      ? "shrink-0 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-300"
                      : n.translation_status === "rejected"
                        ? "shrink-0 rounded-full bg-red-500/15 px-2.5 py-1 text-xs font-bold text-red-300"
                        : "shrink-0 rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-300"
                  }
                >
                  {n.translation_status === "approved"
                    ? "No ar · tradução liberada"
                    : n.translation_status === "rejected"
                      ? "No ar · tradução não aprovada"
                      : "No ar · tradução aguardando aprovação"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!isAdminUser && (
          <p className="mt-3 text-xs text-ink/60">
            Obras novas entram no ar na hora; o que aguarda a aprovação do
            admin é a tradução.
          </p>
        )}
      </section>

      <section aria-label="Guia completo do site">
        <h2 className="section-title mb-3">Guia completo do site</h2>
        <GuideSteps />
      </section>

      <nav className="panel space-y-2 p-4 text-sm sm:p-5">
        <h2 className="section-title">Atalhos</h2>
        <Link href="/traducao" className="block hover:text-accent">Tradução e chave NVIDIA para capas</Link>
        <Link href="/biblioteca?estante=1" className="block hover:text-accent">Minha estante</Link>
        <Link href="/guia" className="block hover:text-accent">Guia do site</Link>
        <Link href="/termos" className="block hover:text-accent">Termos de uso</Link>
        <Link href="/privacidade" className="block hover:text-accent">Privacidade</Link>
        <Link href="/direitos" className="block hover:text-accent">Direitos e denúncia</Link>
      </nav>
    </div>
  );
}
