import { NextResponse } from "next/server";
import { wakeTranslatorDetailed } from "@/lib/server/dispatch";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/** Recoloca os trabalhos com erro do usuário na fila e acorda o tradutor. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const supabase = getServiceSupabase();
  const body = await req.json().catch(() => ({}));
  const provider =
    body.provider === "gemini" || body.provider === "nvidia" ? body.provider : null;
  const imageProvider =
    body.imageProvider === "gemini" || body.imageProvider === "nvidia"
      ? body.imageProvider
      : null;

  // Limpa trabalhos repetidos do mesmo capítulo (tentativas antigas):
  // fica só o mais recente de cada capítulo.
  const { data: allJobs } = await supabase
    .from("translation_jobs")
    .select("id, chapter_id, status, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  const seenChapters = new Set<string>();
  const duplicateJobIds: string[] = [];
  for (const job of allJobs ?? []) {
    const chapterId = job.chapter_id as string;
    if (seenChapters.has(chapterId)) duplicateJobIds.push(job.id as string);
    else seenChapters.add(chapterId);
  }
  if (duplicateJobIds.length > 0) {
    await supabase.from("translation_jobs").delete().in("id", duplicateJobIds);
  }

  // Recoloca os com erro; se um provedor foi pedido, troca também os
  // que já estão na fila para ele (ex.: sair da NVIDIA para o Gemini).
  const updates: Record<string, unknown> = { status: "queued", error: null };
  if (provider) updates.provider = provider;
  if (imageProvider) updates.image_provider = imageProvider;
  const { data, error } = await supabase
    .from("translation_jobs")
    .update(updates)
    .eq("user_id", user.id)
    .in("status", provider ? ["failed", "queued"] : ["failed"])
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
