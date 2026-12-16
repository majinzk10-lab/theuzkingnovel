import { NextResponse } from "next/server";
import { enqueueTranslation } from "@/lib/server/queue";
import { wakeTranslatorDetailed } from "@/lib/server/dispatch";
import { isProvider, PROVIDER_LABEL, type Provider } from "@/lib/providers";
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
    provider?: string;
    imageProvider?: string;
    /** Refaz capítulos já traduzidos (ex.: tradução contaminada). */
    retranslate?: boolean;
    /** Só gera imagens dos capítulos já traduzidos sem imagens. */
    illustrate?: boolean;
  };
  if (!body.novelId) {
    return NextResponse.json({ error: "novelId é obrigatório." }, { status: 400 });
  }

  const supabase = getServiceSupabase();

  // A obra já está no ar, mas a tradução automática só libera
  // depois que o admin aprova a solicitação.
  const { data: novelRow } = await supabase
    .from("novels")
    .select("published, translation_status")
    .eq("id", body.novelId)
    .maybeSingle();
  if (!novelRow) {
    return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  }
  if (!novelRow.published) {
    return NextResponse.json(
      { error: "Esta obra ainda não está no ar." },
      { status: 403 },
    );
  }
  if (novelRow.translation_status !== "approved") {
    return NextResponse.json(
      {
        error:
          novelRow.translation_status === "rejected"
            ? "A tradução desta obra não foi aprovada pelo admin. A leitura segue com o tradutor do navegador."
            : "A tradução desta obra aguarda aprovação do admin. Enquanto isso, leia com o tradutor do navegador no capítulo.",
      },
      { status: 403 },
    );
  }

  // Capítulos são traduzidos com NVIDIA (Nemotron). O Gemini é só
  // reserva de capa e não traduz capítulos.
  const { data: credentials } = await supabase
    .from("api_credentials")
    .select("provider, consent, revoked_at")
    .eq("user_id", user.id);
  const usable = new Set(
    (credentials ?? [])
      .filter((c) => c.consent && !c.revoked_at && isProvider(c.provider))
      .map((c) => c.provider as Provider),
  );
  if (body.provider && body.provider !== "nvidia" && body.provider !== "gemini") {
    return NextResponse.json(
      {
        error:
          "Capítulos são traduzidos com a NVIDIA (Nemotron) e o Gemma 4 grátis. " +
          "Cadastre sua chave NVIDIA ou Gemini na aba Tradução (menu ⋮).",
      },
      { status: 400 },
    );
  }
  // Pistas: NVIDIA (Ultra + reserva Lightning) e Gemma 4 grátis via
  // Gemini API, intercaladas no pipeline. Basta uma das chaves.
  const provider: Provider = usable.has("nvidia") ? "nvidia" : "gemini";
  if (!usable.has("nvidia") && !usable.has("gemini")) {
    return NextResponse.json(
      {
        error:
          "Cadastre sua chave NVIDIA ou Gemini (Gemma 4 grátis) na aba " +
          "Tradução (menu ⋮) e consinta com o uso antes de traduzir.",
        provider,
      },
      { status: 400 },
    );
  }
  // Imagens das cenas são geradas com NVIDIA (FLUX) no mesmo trabalho.
  const imageProvider: Provider = "nvidia";

  let query = supabase
    .from("chapters")
    .select("id, number, is_translated, char_count")
    .eq("novel_id", body.novelId)
    .order("number", { ascending: true });
  if (body.chapterIds?.length) query = query.in("id", body.chapterIds);
  const { data: chapters, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Pendentes: capítulos de texto ainda não traduzidos. Capítulos de
  // páginas em imagem (mangá/manhwa) não têm texto e ficam fora.
  const withText = (chapters ?? []).filter((c) => (c.char_count ?? 0) > 0);
  const pending = withText.filter((c) => !c.is_translated);
  // Retradução explícita (capítulos nomeados + retranslate) inclui os
  // já traduzidos: a tradução atual fica no ar até a nova publicar.
  // Ilustrar: capítulos já traduzidos que ainda não têm imagens.
  let wanted = pending;
  if (body.chapterIds?.length && body.retranslate) {
    wanted = withText;
  } else if (body.illustrate) {
    const { data: imageRows } = await supabase
      .from("chapter_images")
      .select("chapter_id")
      .in(
        "chapter_id",
        withText.map((c) => c.id),
      );
    const withImages = new Set((imageRows ?? []).map((r) => r.chapter_id));
    wanted = withText.filter((c) => c.is_translated && !withImages.has(c.id));
  }
  if (wanted.length === 0) {
    return NextResponse.json({ queued: 0, alreadyQueued: 0 });
  }

  // Capítulos que já estão na fila (queued/processing) não entram de novo:
  // apertar "traduzir" outra vez só informa, sem erro de duplicidade.
  const { data: activeJobs } = await supabase
    .from("translation_jobs")
    .select("id, chapter_id")
    .eq("novel_id", body.novelId)
    .in("status", ["queued", "processing"]);
  const activeChapterIds = new Set((activeJobs ?? []).map((j) => j.chapter_id));

  // Retraduzir e ilustrar furam a fila: são pedidos pontuais de correção,
  // não podem esperar atrás de dezenas de capítulos pendentes. Se o job
  // já está na fila, a prioridade dele sobe na hora.
  const jobPriority = body.retranslate ? 10 : body.illustrate ? 5 : 0;
  if (jobPriority > 0) {
    const bumpIds = (activeJobs ?? [])
      .filter((j) => wanted.some((c) => c.id === j.chapter_id))
      .map((j) => j.id);
    if (bumpIds.length > 0) {
      await supabase
        .from("translation_jobs")
        .update({ priority: jobPriority })
        .in("id", bumpIds)
        .eq("status", "queued");
    }
  }
  const targets = wanted.filter((c) => !activeChapterIds.has(c.id));
  const alreadyQueued = wanted.length - targets.length;
  if (targets.length === 0) {
    // Já está na fila: acorda o tradutor mesmo assim, para começar já.
    const wake = await wakeTranslatorDetailed();
    return NextResponse.json({
      queued: 0,
      alreadyQueued,
      provider,
      imageProvider,
      translatorWoken: wake.woken,
      translatorWakeReason: wake.reason,
    });
  }

  const rows = targets.map((c) => ({
    user_id: user.id,
    novel_id: body.novelId,
    chapter_id: c.id,
    status: "queued",
    provider,
    image_provider: imageProvider,
    retranslate: Boolean(body.retranslate && c.is_translated),
    priority: body.retranslate && c.is_translated ? 10 : body.illustrate ? 5 : 0,
  }));
  const { data: jobs, error: insertError } = await supabase
    .from("translation_jobs")
    .insert(rows)
    .select("id");
  if (insertError) {
    return NextResponse.json({ error: insertError.message }, { status: 500 });
  }

  // Redis é só um empurrão opcional: enfileira em paralelo e com teto
  // de tempo. Quem garante a tradução é o banco + GitHub Actions.
  const enqueueResults = await Promise.allSettled(
    (jobs ?? []).map((job) => enqueueTranslation(job.id as string)),
  );
  const enqueued = enqueueResults.filter(
    (r) => r.status === "fulfilled" && r.value,
  ).length;
  // Acorda o tradutor gratuito na hora (segundos), sem esperar o horário.
  const wake = await wakeTranslatorDetailed();

  return NextResponse.json({
    queued: jobs?.length ?? 0,
    alreadyQueued,
    provider,
    imageProvider,
    translatorWoken: wake.woken,
    translatorWakeReason: wake.reason,
    enqueued,
  });
}
