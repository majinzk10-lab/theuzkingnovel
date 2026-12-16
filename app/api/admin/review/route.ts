import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/server/admin";

/** Aprova ou recusa a tradução automática de uma obra (só admin). */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (!(await isAdmin(user.id))) {
    return NextResponse.json({ error: "Só o admin pode revisar obras." }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    action?: "approve" | "reject";
  };
  if (!body.novelId || !["approve", "reject"].includes(body.action ?? "")) {
    return NextResponse.json({ error: "Pedido inválido." }, { status: 400 });
  }
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("id, title, owner_id")
    .eq("id", body.novelId)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });

  const approve = body.action === "approve";
  const { error } = await supabase
    .from("novels")
    .update({
      translation_status: approve ? "approved" : "rejected",
      published: true,
    })
    .eq("id", novel.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await supabase.from("notifications").insert({
    user_id: novel.owner_id,
    type: approve ? "translation_approved" : "translation_rejected",
    title: approve ? "Tradução aprovada! 🎉" : "Tradução não aprovada",
    body: approve
      ? `A tradução automática de "${novel.title}" foi liberada. Abra a obra e aperte "Traduzir capítulos pendentes".`
      : `A tradução automática de "${novel.title}" não foi liberada desta vez. A obra segue no ar com o tradutor do navegador.`,
  });
  return NextResponse.json({ ok: true, approved: approve });
}
