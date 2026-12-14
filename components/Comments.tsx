"use client";

import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

interface CommentRow {
  id: string;
  body: string;
  created_at: string;
  username: string;
}

export function Comments({ novelId }: { novelId: string }) {
  const toast = useToast();
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [body, setBody] = useState("");
  const [loaded, setLoaded] = useState(false);

  async function load() {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setLoaded(true);
      return;
    }
    const { data } = await supabase
      .from("comments")
      .select("id, body, created_at, profiles(username)")
      .eq("novel_id", novelId)
      .order("created_at", { ascending: false })
      .limit(50);
    setComments(
      (data ?? []).map((row: Record<string, unknown>) => ({
        id: row.id as string,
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
    if (!supabase || !body.trim()) return;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast("Entre na sua conta para comentar.", "error");
      return;
    }
    const { error } = await supabase.from("comments").insert({
      novel_id: novelId,
      user_id: userData.user.id,
      body: body.trim(),
    });
    if (error) {
      toast(error.message, "error");
      return;
    }
    setBody("");
    load();
  }

  return (
    <section aria-label="Comentários" className="rounded-2xl border border-white/10 bg-graphite-900 p-4">
      <h2 className="font-bold">Comentários</h2>
      <form onSubmit={submit} className="mt-3 flex gap-2">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Escreva um comentário…"
          maxLength={1000}
          className="flex-1 rounded-lg bg-graphite-800 border border-white/10 px-3 py-2 text-sm outline-none focus:border-royal-purple"
        />
        <button className="rounded-lg bg-royal-purple px-4 py-2 text-sm font-semibold">
          Enviar
        </button>
      </form>
      {loaded && comments.length === 0 && (
        <p className="mt-3 text-sm text-white/55">Nenhum comentário ainda.</p>
      )}
      <ul className="mt-4 space-y-3">
        {comments.map((c) => (
          <li key={c.id} className="text-sm">
            <p className="font-medium">
              {c.username}{" "}
              <span className="text-xs font-normal text-white/40">
                {new Date(c.created_at).toLocaleDateString("pt-BR")}
              </span>
            </p>
            <p className="text-white/80">{c.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
