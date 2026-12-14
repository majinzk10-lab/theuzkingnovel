import { NextResponse } from "next/server";
import { enqueueTranslation, isQueueConfigured } from "@/lib/server/queue";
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
  };
  if (!body.novelId) {
    return NextResponse.json({ error: "novelId é obrigatório." }, { status: 400 });
  }

  const supabase = getServiceSupabase();

  // Provedor: o pedido no corpo; se omitido, o único configurado —
  // ou NVIDIA quando os dois estão configurados.
  const { data: credentials } = await supabase
    .from("api_credentials")
    .select("provider, consent, revoked_at")
    .eq("user_id", user.id);
  const usable = new Set(
    (credentials ?? [])
      .filter((c) => c.consent && !c.revoked_at && isProvider(c.provider))
      .map((c) => c.provider as Provider),
  );
  let provider: Provider;
  if (isProvider(body.provider)) {
    provider = body.provider;
  } else if (body.provider) {
    return NextResponse.json(
      { error: "Provedor inválido: use nvidia ou gemini." },
      { status: 400 },
    );
  } else if (usable.size === 1) {
    provider = [...usable][0];
  } else {
    provider = "nvidia";
  }
  if (!usable.has(provider)) {
    return NextResponse.json(
      {
        error:
          `Cadastre sua chave ${PROVIDER_LABEL[provider]} na aba Tradução ` +
          "(menu ⋮) e consinta com o uso antes de traduzir.",
        provider,
      },
      { status: 400 },
    );
  }

  // Imagens são escolha separada: FLUX via NVIDIA (padrão quando há
  // chave NVIDIA, inclusive +18) ou imagem do Gemini. Sem a chave do
  // provedor de imagem escolhido, erro claro — sem trocar em silêncio.
  let imageProvider: Provider;
  if (isProvider(body.imageProvider)) {
    imageProvider = body.imageProvider;
  } else if (body.imageProvider) {
    return NextResponse.json(
      { error: "Provedor de imagens inválido: use nvidia (FLUX) ou gemini." },
      { status: 400 },
    );
  } else if (usable.has("nvidia")) {
    imageProvider = "nvidia";
  } else {
    imageProvider = provider;
  }
  if (!usable.has(imageProvider)) {
    return NextResponse.json(
      {
        error:
          imageProvider === "nvidia"
            ? "Para ilustrar com o FLUX, cadastre sua chave NVIDIA na aba " +
              "Tradução (menu ⋮) e consinta com o uso."
            : "Para ilustrar com o Gemini, cadastre sua chave Gemini na aba " +
              "Tradução (menu ⋮) e consinta com o uso.",
        provider,
        imageProvider,
      },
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
  const wake = await wakeTranslatorDetailed();

  return NextResponse.json({
    queued: jobs?.length ?? 0,
    alreadyQueued,
    provider,
    imageProvider,
    translatorWoken: wake.woken,
    translatorWakeReason: wake.reason,
    enqueued,
    warning: isQueueConfigured()
      ? undefined
      : "Fila registrada, mas o worker/Redis ainda não está configurado no servidor — a tradução começa quando ele estiver no ar.",
  });
}
