import { NextResponse } from "next/server";
import { wakeTranslatorDetailed } from "@/lib/server/dispatch";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/** Recoloca os trabalhos com erro do usuário na fila e acorda o tradutor. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("translation_jobs")
    .update({ status: "queued", error: null })
    .eq("user_id", user.id)
    .eq("status", "failed")
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const wake = data && data.length > 0
    ? await wakeTranslatorDetailed()
    : { woken: false, reason: null };
  return NextResponse.json({
    requeued: data?.length ?? 0,
    translatorWoken: wake.woken,
    translatorWakeReason: wake.reason,
  });
}
