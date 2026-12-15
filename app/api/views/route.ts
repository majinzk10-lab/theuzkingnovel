import { NextResponse } from "next/server";
import { getServiceSupabase } from "@/lib/supabase/server";

/** Conta visualização da obra e/ou do capítulo. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    chapterId?: string;
  };
  const supabase = getServiceSupabase();
  if (body.novelId) {
    const { data } = await supabase.from("novels").select("views_count").eq("id", body.novelId).maybeSingle();
    if (data) await supabase.from("novels").update({ views_count: (data.views_count ?? 0) + 1 }).eq("id", body.novelId);
  }
  if (body.chapterId) {
    const { data } = await supabase.from("chapters").select("views_count").eq("id", body.chapterId).maybeSingle();
    if (data) await supabase.from("chapters").update({ views_count: (data.views_count ?? 0) + 1 }).eq("id", body.chapterId);
  }
  return NextResponse.json({ ok: true });
}
