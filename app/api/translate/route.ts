import { NextResponse } from "next/server";
import { enqueueTranslation, isQueueConfigured } from "@/lib/server/queue";
import { wakeTranslator } from "@/lib/server/dispatch";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/**
 * Enfileira a tradução dos capítulos pendentes de uma obra.
 * O trabalho roda no worker (BullMQ/Redis), em segundo plano,
 * mesmo com a tela fechada. Sem Redis, os jobs ficam registrados
 * como "queued" e a resposta avisa honestamente.
 */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    chapterIds?: string[];
  };
  if (!body.novelId) {
    return NextResponse.json({ error: "novelId é obrigatório." }, { status: 400 });
  }

  const supabase = getServiceSupabase();

  const { data: credential } = await supabase
    .from("api_credentials")
    .select("consent, revoked_at")
    .eq("user_id", user.id)
    .eq("provider", "nvidia")
    .maybeSingle();
  if (!credential || credential.revoked_at || !credential.consent) {
    return NextResponse.json(
      { error: "Cadastre sua chave NVIDIA na aba Tradução (menu ⋮) antes de traduzir." },
      { status: 400 },
    );
  }

  let query = supabase
    .from("chapters")
    .select("id, number, is_translated")
    .eq("novel_id", body.novelId)
    .order("number", { ascending: true });
  if (body.chapterIds?.length) query = query.in("id", body.chapterIds);
  const { data: chapters, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Pendentes: não traduzidos. Capítulos traduzidos sem imagem também
  // entram (o pipeline completa imagens/repara idioma sem regenerar).
  const pending = (chapters ?? []).filter((c) => !c.is_translated);
  const wanted = body.chapterIds?.length ? (chapters ?? []) : pending;
  if (wanted.length === 0) {
    return NextResponse.json({ queued: 0, alreadyQueued: 0 });
  }

  // Capítulos que já estão na fila (queued/processing) não entram de novo:
  // apertar "traduzir" outra vez só informa, sem erro de duplicidade.
  const { data: activeJobs } = await supabase
    .from("translation_jobs")
    .select("chapter_id")
    .eq("novel_id", body.novelId)
    .in("status", ["queued", "processing"]);
  const activeChapterIds = new Set((activeJobs ?? []).map((j) => j.chapter_id));
  const targets = wanted.filter((c) => !activeChapterIds.has(c.id));
  const alreadyQueued = wanted.length - targets.length;
  if (targets.length === 0) {
    // Já está na fila: acorda o tradutor mesmo assim, para começar já.
    const translatorWoken = await wakeTranslator();
    return NextResponse.json({ queued: 0, alreadyQueued, translatorWoken });
  }

  const rows = targets.map((c) => ({
    user_id: user.id,
    novel_id: body.novelId,
    chapter_id: c.id,
    status: "queued",
  }));
  const { data: jobs, error: insertError } = await supabase
    .from("translation_jobs")
    .insert(rows)
    .select("id");
  if (insertError) {
    return NextResponse.json({ error: insertError.message }, { status: 500 });
  }

  let enqueued = 0;
  for (const job of jobs ?? []) {
    if (await enqueueTranslation(job.id as string)) enqueued++;
  }
  // Acorda o tradutor gratuito na hora (segundos), sem esperar o horário.
  const translatorWoken = await wakeTranslator();

  return NextResponse.json({
    queued: jobs?.length ?? 0,
    alreadyQueued,
    translatorWoken,
    enqueued,
    warning: isQueueConfigured()
      ? undefined
      : "Fila registrada, mas o worker/Redis ainda não está configurado no servidor — a tradução começa quando ele estiver no ar.",
  });
}
