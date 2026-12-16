import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/server/admin";

/** Aprova ou recusa uma obra enviada (só admin). */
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
      review_status: approve ? "approved" : "rejected",
      published: approve,
      published_at: approve ? new Date().toISOString() : null,
    })
    .eq("id", novel.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await supabase.from("notifications").insert({
    user_id: novel.owner_id,
    type: approve ? "novel_approved" : "novel_rejected",
    title: approve ? "Sua obra foi aprovada! 🎉" : "Sua obra não foi aprovada",
    body: approve
      ? `"${novel.title}" já está no ar para todo mundo ler.`
      : `"${novel.title}" não entrou no catálogo desta vez. Você pode ajustar e enviar de novo.`,
  });
  return NextResponse.json({ ok: true, approved: approve });
}
