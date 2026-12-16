import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/server/admin";

/** Lista obras aguardando aprovação de tradução (só admin). */
export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (!(await isAdmin(user.id))) {
    return NextResponse.json({ error: "Só o admin pode ver a revisão." }, { status: 403 });
  }
  const supabase = getServiceSupabase();
  const { data: novels } = await supabase
    .from("novels")
    .select("id, title, author, synopsis, cover_url, genres, is_adult, rights_type, owner_id, translation_status, created_at")
    .eq("translation_status", "pending")
    .order("created_at", { ascending: true });
  const list = [];
  for (const novel of novels ?? []) {
    const [{ data: owner }, { count }] = await Promise.all([
      supabase.from("profiles").select("username").eq("id", novel.owner_id).maybeSingle(),
      supabase
        .from("chapters")
        .select("id", { count: "exact", head: true })
        .eq("novel_id", novel.id),
    ]);
    list.push({
      ...novel,
      ownerUsername: owner?.username ?? "usuário",
      chaptersCount: count ?? 0,
    });
  }
  return NextResponse.json({ pending: list });
}
