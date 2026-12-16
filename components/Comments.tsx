"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

interface CommentRow {
  id: string;
  user_id: string;
  body: string;
  created_at: string;
  username: string;
}

export function Comments({ novelId }: { novelId: string }) {
  const toast = useToast();
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function load() {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setLoaded(true);
      return;
    }
    const [{ data }, { data: userData }] = await Promise.all([
      supabase
        .from("comments")
        .select("id, user_id, body, created_at, profiles(username)")
        .eq("novel_id", novelId)
        .eq("is_deleted", false)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase.auth.getUser(),
    ]);
    setUserId(userData.user?.id ?? null);
    setComments(
      (data ?? []).map((row: Record<string, unknown>) => ({
        id: row.id as string,
        user_id: row.user_id as string,
        body: row.body as string,
        created_at: row.created_at as string,
        username:
          (row.profiles as { username: string } | null)?.username ?? "leitor",
      })),
    );
    setLoaded(true);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novelId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase || !body.trim() || sending) return;
    if (!userId) {
      toast("Entre na sua conta para comentar.", "error");
      return;
    }
    setSending(true);
    try {
      const { error } = await supabase.from("comments").insert({
        novel_id: novelId,
        user_id: userId,
        body: body.trim(),
      });
      if (error) {
        toast(
          "Não consegui enviar o comentário. Se a obra é +18, confirme sua idade nela e tente de novo.",
          "error",
        );
        return;
      }
      setBody("");
      toast("Comentário publicado!", "success");
      load();
    } finally {
      setSending(false);
    }
  }

  async function remove(id: string) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { error } = await supabase
      .from("comments")
      .update({ is_deleted: true })
      .eq("id", id);
    if (error) {
      toast("Não consegui apagar o comentário.", "error");
      return;
    }
    setComments((prev) => prev.filter((c) => c.id !== id));
  }

  return (
    <section aria-label="Comentários" className="panel p-4">
      <h2 className="section-title">Comentários</h2>
      {loaded && !userId ? (
        <p className="mt-3 text-sm text-dim">
          <Link href="/entrar" className="font-semibold text-accent hover:underline">
            Entre na sua conta
          </Link>{" "}
          para comentar e participar da comunidade.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-3 flex gap-2">
          <input
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Escreva um comentário…"
            maxLength={1000}
            className="input flex-1"
          />
          <button className="btn-primary shrink-0" disabled={sending}>
            {sending ? "Enviando…" : "Enviar"}
          </button>
        </form>
      )}
      {loaded && comments.length === 0 && (
        <p className="mt-3 text-sm text-dim">Nenhum comentário ainda. Seja o primeiro!</p>
      )}
      <ul className="mt-4 space-y-3">
        {comments.map((c) => (
          <li key={c.id} className="text-sm">
            <p className="flex items-center gap-2 font-medium">
              {c.username}{" "}
              <span className="text-xs font-normal text-dim">
                {new Date(c.created_at).toLocaleDateString("pt-BR")}
              </span>
              {userId === c.user_id && (
                <button
                  onClick={() => remove(c.id)}
                  aria-label="Apagar meu comentário"
                  className="text-dim hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </p>
            <p className="text-ink/90">{c.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
