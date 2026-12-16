import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { CommunityBoard, type CommunityPost } from "@/components/CommunityBoard";
import { getReadSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

interface RecentComment {
  id: string;
  body: string;
  created_at: string;
  username: string;
  novelId: string;
  novelTitle: string;
}

async function loadCommunity(): Promise<{
  posts: CommunityPost[];
  comments: RecentComment[];
}> {
  const supabase = getReadSupabase();
  if (!supabase) return { posts: [], comments: [] };
  const [{ data: posts }, { data: comments }] = await Promise.all([
    supabase
      .from("community_posts")
      .select("id, user_id, body, created_at, profiles(username)")
      .eq("is_deleted", false)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("comments")
      .select("id, body, created_at, novel_id, profiles(username), novels(title)")
      .eq("is_deleted", false)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  return {
    posts: (posts ?? []).map((row: Record<string, unknown>) => ({
      id: row.id as string,
      user_id: row.user_id as string,
      body: row.body as string,
      created_at: row.created_at as string,
      username:
        (row.profiles as { username: string } | null)?.username ?? "leitor",
    })),
    comments: (comments ?? []).map((row: Record<string, unknown>) => ({
      id: row.id as string,
      body: row.body as string,
      created_at: row.created_at as string,
      username:
        (row.profiles as { username: string } | null)?.username ?? "leitor",
      novelId: row.novel_id as string,
      novelTitle:
        (row.novels as { title: string } | null)?.title ?? "uma obra",
    })),
  };
}

export default async function ComunidadePage() {
  const { posts, comments } = await loadCommunity();
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <MessagesSquare className="h-7 w-7 text-accent" aria-hidden />
        <h1 className="page-title">Comunidade</h1>
      </div>
      <p className="text-sm leading-relaxed text-dim">
        O espaço dos leitores do TheuzKingNovel: deixe recados no mural e
        veja o que a comunidade está comentando nas obras.
      </p>

      <CommunityBoard initialPosts={posts} />

      <section aria-label="Comentários recentes" className="panel p-4">
        <h2 className="section-title">Comentários recentes nas obras</h2>
        {comments.length === 0 ? (
          <p className="mt-3 text-sm text-dim">
            Nenhum comentário ainda. Abra uma obra e seja o primeiro a
            comentar!
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {comments.map((c) => (
              <li key={c.id} className="text-sm">
                <p className="font-medium">
                  {c.username}{" "}
                  <span className="text-xs font-normal text-dim">
                    {new Date(c.created_at).toLocaleDateString("pt-BR")} · em{" "}
                    <Link
                      href={`/obra/${c.novelId}`}
                      className="font-semibold text-accent hover:underline"
                    >
                      {c.novelTitle}
                    </Link>
                  </span>
                </p>
                <p className="text-ink/90">{c.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
