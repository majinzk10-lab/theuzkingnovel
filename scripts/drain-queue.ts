/**
 * Tradutor gratuito via GitHub Actions.
 *
 * Em vez de um worker ligado 24h, o GitHub acorda este script de tempos em
 * tempos: ele traduz os capítulos que estiverem na fila (translation_jobs
 * com status "queued"), um depois do outro, até a fila esvaziar ou acabar
 * o tempo da execução. O restante continua na fila para a próxima rodada.
 *
 * Uso: npm run drain
 * Requer NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e
 * CREDENTIALS_MASTER_KEY no ambiente. Não precisa de Redis.
 */
import { processTranslationJob } from "../lib/server/pipeline";
import { getServiceSupabase } from "../lib/supabase/server";
import { RateLimitError, sleep } from "../lib/server/translation-core";

const BUDGET_MINUTES = Number(process.env.DRAIN_MINUTES ?? "25");

async function main() {
  const supabase = getServiceSupabase();
  const deadline = Date.now() + BUDGET_MINUTES * 60_000;

  // Jobs presos em "processing" há mais de 40 minutos provavelmente são de
  // uma execução interrompida: voltam para a fila.
  const staleBefore = new Date(Date.now() - 40 * 60_000).toISOString();
  await supabase
    .from("translation_jobs")
    .update({ status: "queued" })
    .eq("status", "processing")
    .lt("updated_at", staleBefore);

  let done = 0;
  while (Date.now() < deadline) {
    const { data: jobs, error } = await supabase
      .from("translation_jobs")
      .select("id")
      .eq("status", "queued")
      .order("priority", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1);
    if (error) throw new Error(`Falha ao ler a fila: ${error.message}`);
    if (!jobs || jobs.length === 0) break;

    const jobId = jobs[0].id as string;
    console.log(`[tradutor] traduzindo job ${jobId}…`);
    try {
      await processTranslationJob(jobId);
      done++;
      console.log(`[tradutor] job ${jobId} concluído (${done} nesta rodada).`);
    } catch (err) {
      if (err instanceof RateLimitError) {
        // Limite do provedor: encerra a rodada em vez de queimar a fila
        // inteira com 429. O restante continua na próxima rodada.
        console.error(`[tradutor] limite do provedor, encerrando a rodada: ${err.message}`);
        break;
      }
      // O pipeline já registra o erro no job; segue para o próximo.
      console.error(
        `[tradutor] job ${jobId} falhou: ${err instanceof Error ? err.message : err}`,
      );
    }
    // Respiro entre capítulos para não estourar o limite da API.
    await sleep(3_000);
  }

  console.log(
    done === 0
      ? "[tradutor] fila vazia, nada para traduzir."
      : `[tradutor] rodada encerrada: ${done} capítulo(s) processado(s).`,
  );
}

main().catch((err) => {
  console.error(`[tradutor] erro fatal: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
