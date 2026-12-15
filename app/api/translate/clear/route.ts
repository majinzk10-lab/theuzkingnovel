import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/** Limpa a fila do usuário para começar de novo. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("translation_jobs")
    .delete()
    .eq("user_id", user.id)
    .in("status", ["queued", "failed", "paused", "processing"])
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ cleared: data?.length ?? 0 });
}
