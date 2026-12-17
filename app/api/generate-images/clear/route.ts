import { NextResponse, type NextRequest } from "next/server";
import { createServiceSupabase } from "@/lib/supabase/server";
import { authorizeNovelAction } from "@/lib/server/novel-access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Apaga TODAS as imagens das cenas de uma obra (linhas, arquivos e
 * pedidos da fila), a pedido do dono/admin. As aparências salvas
 * dos personagens ficam, para uma geração futura reutilizar.
 */
export async function POST(request: NextRequest) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const body = (await request.json().catch(() => ({}))) as { novelId?: string };
  if (!body.novelId) {
    return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  }

  const supabase = createServiceSupabase();
  const access = await authorizeNovelAction(supabase, token, body.novelId);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }
  const { novel } = access;

  const { data: chapters } = await supabase
    .from("chapters")
    .select("id")
    .eq("novel_id", novel.id);
  const chapterIds = (chapters ?? []).map((c) => c.id as string);

  let removedImages = 0;
  if (chapterIds.length > 0) {
    const { data: images } = await supabase
      .from("chapter_images")
      .select("id, image_url")
      .in("chapter_id", chapterIds)
      .limit(5000);
    const rows = images ?? [];
    const paths = rows
      .map((i) => String(i.image_url))
      .filter((p) => p && !p.startsWith("http"));
    for (let i = 0; i < paths.length; i += 100) {
      await supabase.storage.from("chapter-images").remove(paths.slice(i, i + 100));
    }
    if (rows.length > 0) {
      await supabase
        .from("chapter_images")
        .delete()
        .in("id", rows.map((i) => i.id));
      removedImages = rows.length;
    }
  }

  await supabase.from("image_jobs").delete().eq("novel_id", novel.id);

  return NextResponse.json({ ok: true, removedImages });
}
