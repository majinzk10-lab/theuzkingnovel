"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

export interface CommunityPost {
  id: string;
  user_id: string;
  body: string;
  created_at: string;
  username: string;
}

export function CommunityBoard({ initialPosts }: { initialPosts: CommunityPost[] }) {
  const toast = useToast();
  const [posts, setPosts] = useState<CommunityPost[]>(initialPosts);
  const [body, setBody] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(false);

  async function load() {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setLoaded(true);
      return;
    }
    const [{ data }, { data: userData }] = await Promise.all([
      supabase
        .from("community_posts")
        .select("id, user_id, body, created_at, profiles(username)")
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase.auth.getUser(),
    ]);
    setUserId(userData.user?.id ?? null);
    if (data) {
      setPosts(
        data.map((row: Record<string, unknown>) => ({
          id: row.id as string,
          user_id: row.user_id as string,
          body: row.body as string,
          created_at: row.created_at as string,
          username:
            (row.profiles as { username: string } | null)?.username ?? "leitor",
        })),
      );
    }
    setLoaded(true);
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase || !body.trim() || sending) return;
    if (!userId) {
      toast("Entre na sua conta para participar da comunidade.", "error");
      return;
    }
    setSending(true);
    try {
      const { error } = await supabase.from("community_posts").insert({
        user_id: userId,
        body: body.trim(),
      });
      if (error) {
        toast("Não consegui publicar. Tente de novo.", "error");
        return;
      }
      setBody("");
      toast("Publicado na comunidade!", "success");
      load();
    } finally {
      setSending(false);
    }
  }

  async function remove(id: string) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { error } = await supabase
      .from("community_posts")
      .update({ is_deleted: true })
      .eq("id", id);
    if (error) {
      toast("Não consegui apagar.", "error");
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== id));
  }

  return (
    <section aria-label="Mural da comunidade" className="panel p-4">
      <h2 className="section-title">Mural da comunidade</h2>
      <p className="mt-1 text-sm text-dim">
        Deixe um recado, peça uma obra ou converse com outros leitores.
      </p>
      {loaded && !userId ? (
        <p className="mt-3 text-sm text-dim">
          <Link href="/entrar" className="font-semibold text-accent hover:underline">
            Entre na sua conta
          </Link>{" "}
          para escrever no mural.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-3 flex gap-2">
          <input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Escreva para a comunidade…"
            maxLength={2000}
            className="input flex-1"
          />
          <button className="btn-primary shrink-0" disabled={sending}>
            {sending ? "Publicando…" : "Publicar"}
          </button>
        </form>
      )}
      {loaded && posts.length === 0 && (
        <p className="mt-3 text-sm text-dim">
          Nenhum recado ainda. Seja o primeiro a escrever!
        </p>
      )}
      <ul className="mt-4 space-y-3">
        {posts.map((p) => (
          <li key={p.id} className="text-sm">
            <p className="flex items-center gap-2 font-medium">
              {p.username}{" "}
              <span className="text-xs font-normal text-dim">
                {new Date(p.created_at).toLocaleDateString("pt-BR")}
              </span>
              {userId === p.user_id && (
                <button
                  onClick={() => remove(p.id)}
                  aria-label="Apagar meu recado"
                  className="text-dim hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </p>
            <p className="text-ink/90">{p.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
