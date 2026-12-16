import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/server/admin";

/**
 * Prévia de obra ainda não publicada (em revisão): só o dono ou o
 * admin. Sem ?chapter, devolve a obra e a lista de capítulos; com
 * ?chapter=N, devolve o texto daquele capítulo.
 */
export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const chapterParam = url.searchParams.get("chapter");
  if (!id) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  const admin = await isAdmin(user.id);
  if (novel.owner_id !== user.id && !admin) {
    return NextResponse.json(
      { error: "Esta obra ainda está em revisão." },
      { status: 403 },
    );
  }
  if (chapterParam) {
    const number = Number(chapterParam);
    const { data: chapter } = await supabase
      .from("chapters")
      .select("number, title, original_text, translated_text, is_translated")
      .eq("novel_id", id)
      .eq("number", number)
      .maybeSingle();
    if (!chapter) return NextResponse.json({ error: "Capítulo não encontrado." }, { status: 404 });
    return NextResponse.json({
      novel: { id: novel.id, title: novel.title, review_status: novel.review_status },
      chapter,
      isAdmin: admin,
    });
  }
  const { data: chapters } = await supabase
    .from("chapters")
    .select("number, title, is_translated")
    .eq("novel_id", id)
    .order("number", { ascending: true });
  const { data: owner } = await supabase
    .from("profiles")
    .select("username")
    .eq("id", novel.owner_id)
    .maybeSingle();
  return NextResponse.json({
    novel: { ...novel, ownerUsername: owner?.username ?? "usuário" },
    chapters: chapters ?? [],
    isAdmin: admin,
  });
}
