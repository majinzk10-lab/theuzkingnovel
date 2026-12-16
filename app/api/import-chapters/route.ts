import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/** Acrescenta capítulos a uma obra recém-importada, em lotes. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    startNumber?: number;
    chapters?: { title: string; text: string; images?: string[] }[];
  };
  if (!body.novelId || !body.chapters?.length) {
    return NextResponse.json({ error: "Lote vazio." }, { status: 400 });
  }
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase.from("novels").select("id, owner_id, admin_locked").eq("id", body.novelId).maybeSingle();
  if (!novel || novel.owner_id !== user.id) {
    return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  }
  if (novel.admin_locked) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .maybeSingle();
    if (profile?.role !== "admin") {
      return NextResponse.json(
        { error: "Esta obra foi arrumada pelo admin e está travada: só ele pode alterar." },
        { status: 403 },
      );
    }
  }
  const start = body.startNumber ?? 1;
  const rows = body.chapters.map((c, i) => ({
    novel_id: body.novelId,
    number: start + i,
    title: c.title || `Capítulo ${start + i}`,
    original_text: c.text || "",
    is_translated: false,
    char_count: (c.text || "").length,
    published_at: new Date().toISOString(),
  }));
  const { data: inserted, error } = await supabase.from("chapters").insert(rows).select("id, number");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  for (let i = 0; i < body.chapters.length; i++) {
    const images = body.chapters[i].images ?? [];
    const chapterId = inserted?.find((r) => r.number === start + i)?.id;
    if (!chapterId || images.length === 0) continue;
    await supabase.from("chapter_images").insert(
      images.filter((img) => img.startsWith("uploads/")).map((img, j) => ({
        chapter_id: chapterId,
        image_url: img,
        paragraph_index: j,
        prompt: "Página do arquivo",
      })),
    );
  }
  return NextResponse.json({ added: rows.length });
}
