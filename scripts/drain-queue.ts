/**
 * Tradutor gratuito via GitHub Actions.
 *
 * Em vez de um worker ligado 24h, o GitHub acorda este script de tempos em
 * tempos: ele traduz os capítulos que estiverem na fila (translation_jobs
 * com status "queued") em várias pistas simultâneas (capítulos diferentes
 * ao mesmo tempo, cada um com a chave de quem pediu), até a fila esvaziar
 * ou acabar o tempo da execução. O restante continua para a próxima rodada.
 * O combustível é sempre a API dos usuários/doadores — sem chave do site.
 *
 * Uso: npm run drain
 * Requer NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e
 * CREDENTIALS_MASTER_KEY no ambiente. Não precisa de Redis.
 */
import { processTranslationJob } from "../lib/server/pipeline";
import { getServiceSupabase } from "../lib/supabase/server";
import { RateLimitError, sleep } from "../lib/server/translation-core";

const BUDGET_MINUTES = Number(process.env.DRAIN_MINUTES ?? "25");
// Pistas simultâneas: capítulos diferentes traduzindo ao mesmo tempo.
// O limite é a chave de cada usuário (429 faz a pista esperar/voltar).
const LANES = Math.max(1, Number(process.env.DRAIN_CONCURRENCY ?? "4"));

async function main() {
  const supabase = getServiceSupabase();
  const deadline = Date.now() + BUDGET_MINUTES * 60_000;

  // Jobs presos em "processing" há mais de 40 minutos provavelmente são de
  // uma execução interrompida: voltam para a fila.
  const staleBefore = new Date(Date.now() - 75 * 60_000).toISOString();
  await supabase
    .from("translation_jobs")
    .update({ status: "queued" })
    .eq("status", "processing")
    .lt("updated_at", staleBefore);

  let done = 0;
  let rateLimited = false;

  async function lane(laneId: number) {
    while (Date.now() < deadline && !rateLimited) {
      const { data: jobs, error } = await supabase
        .from("translation_jobs")
        .select("id")
        .eq("status", "queued")
        .order("priority", { ascending: false })
        .order("created_at", { ascending: true })
        .limit(LANES);
      if (error) throw new Error(`Falha ao ler a fila: ${error.message}`);
      if (!jobs || jobs.length === 0) return;

      // Reivindica um job de forma atômica: só quem mudar queued->processing
      // fica com ele, então nenhuma pista traduz o mesmo capítulo.
      let jobId: string | null = null;
      for (const candidate of jobs) {
        const { data: claimed } = await supabase
          .from("translation_jobs")
          .update({ status: "processing" })
          .eq("id", candidate.id)
          .eq("status", "queued")
          .select("id");
        if (claimed && claimed.length > 0) {
          jobId = candidate.id as string;
          break;
        }
      }
      if (!jobId) {
        await sleep(2_000);
        continue;
      }

      console.log(`[tradutor] pista ${laneId} traduzindo job ${jobId}…`);
      try {
        await processTranslationJob(jobId);
        done++;
        console.log(`[tradutor] pista ${laneId} concluiu job ${jobId} (${done} nesta rodada).`);
      } catch (err) {
        if (err instanceof RateLimitError) {
          // Todas as chaves no limite: espera 60s e continua a rodada
          // (tradutor contínuo, sem encerrar nem esperar horário).
          console.error(`[tradutor] limite em todas as chaves, esperando 60s: ${err.message}`);
          await sleep(60_000);
          continue;
        }
        console.error(
          `[tradutor] job ${jobId} falhou: ${err instanceof Error ? err.message : err}`,
        );
      }
      // Respiro curto entre capítulos da mesma pista.
      await sleep(1_500);
    }
  }

  await Promise.all(Array.from({ length: LANES }, (_, i) => lane(i + 1)));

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
