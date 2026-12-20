import { NextResponse, type NextRequest } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Apaga TODAS as imagens das cenas de uma obra (linhas, arquivos e
 * pedidos da fila), a pedido do dono/admin. As aparências salvas
 * dos personagens ficam, para uma geração futura reutilizar; os
 * retratos de referência são apagados para renascerem no gerador
 * e estilo atuais.
 */
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { novelId?: string };
  if (!body.novelId) {
    return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  }

  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("*")
    .eq("id", body.novelId)
    .maybeSingle();
  if (!novel) {
    return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  }
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && novel.owner_id !== user.id) {
    return NextResponse.json(
      { error: "Só o dono da obra ou o admin podem apagar as imagens das cenas." },
      { status: 403 },
    );
  }
  if (!isAdmin && novel.admin_locked) {
    return NextResponse.json(
      { error: "Esta obra foi arrumada pelo admin e está travada: só ele pode apagar imagens." },
      { status: 403 },
    );
  }

  const { data: chapters } = await supabase
    .from("chapters")
    .select("id")
    .eq("novel_id", novel.id);
  const chapterIds = (chapters ?? []).map((c) => c.id as string);

  let removedImages = 0;
  if (chapterIds.length > 0) {
    // Em levas de 100 capítulos: uma lista com centenas de ids
    // estoura o tamanho da consulta e volta vazia.
    const rows: { id: string; image_url: string }[] = [];
    for (let i = 0; i < chapterIds.length; i += 100) {
      const { data: images } = await supabase
        .from("chapter_images")
        .select("id, image_url")
        .in("chapter_id", chapterIds.slice(i, i + 100))
        .limit(1000);
      rows.push(...(images ?? []));
    }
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

  // Retratos de referência renascem no gerador/estilo atuais.
  const { data: refs } = await supabase
    .from("novel_characters")
    .select("reference_image_url")
    .eq("novel_id", novel.id)
    .not("reference_image_url", "is", null);
  const refPaths = (refs ?? [])
    .map((r) => String(r.reference_image_url))
    .filter((p) => p && !p.startsWith("http"));
  if (refPaths.length > 0) {
    await supabase.storage.from("chapter-images").remove(refPaths);
    await supabase
      .from("novel_characters")
      .update({ reference_image_url: null })
      .eq("novel_id", novel.id);
  }

  return NextResponse.json({ ok: true, removedImages });
}
