import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/server/admin";

export const maxDuration = 120;

/**
 * Exclui uma obra (dono ou admin; obra travada pelo admin, só admin).
 * Capítulos, imagens, comentários e demais dados caem por cascata;
 * os arquivos do Storage (capa e páginas) são apagados junto.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const { id } = await params;
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("id, owner_id, cover_url, admin_locked")
    .eq("id", id)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  const admin = await isAdmin(user.id);
  const isOwner = novel.owner_id === user.id;
  if (!admin && !isOwner) {
    return NextResponse.json({ error: "Sem permissão para excluir esta obra." }, { status: 403 });
  }
  if (novel.admin_locked && !admin) {
    return NextResponse.json({ error: "Obra travada pelo admin." }, { status: 403 });
  }

  // Arquivos do Storage (melhor esforço; a obra some de qualquer forma).
  try {
    if (novel.cover_url) {
      const marker = "/covers/";
      const idx = novel.cover_url.indexOf(marker);
      if (idx >= 0) {
        await supabase.storage.from("covers").remove([novel.cover_url.slice(idx + marker.length)]);
      }
    }
    const base = `${novel.owner_id}/${novel.id}`;
    const { data: folders } = await supabase.storage.from("chapter-images").list(base);
    for (const folder of folders ?? []) {
      const { data: files } = await supabase.storage
        .from("chapter-images")
        .list(`${base}/${folder.name}`);
      const paths = (files ?? []).map((f) => `${base}/${folder.name}/${f.name}`);
      if (paths.length) await supabase.storage.from("chapter-images").remove(paths);
    }
  } catch {
    /* segue para apagar a obra */
  }

  const { error } = await supabase.from("novels").delete().eq("id", id);
  if (error) {
    return NextResponse.json({ error: "Não consegui excluir a obra agora." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
