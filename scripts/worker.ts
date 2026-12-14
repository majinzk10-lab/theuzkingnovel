/**
 * Worker de tradução (processo contínuo, fora da Vercel).
 * Uso: npm run worker
 * Requer REDIS_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * e CREDENTIALS_MASTER_KEY no ambiente.
 * Dois capítulos em paralelo; a tradução continua com a tela fechada.
 */
import { Worker } from "bullmq";
import { processTranslationJob } from "../lib/server/pipeline";
import { serverEnv } from "../lib/env";
import { getRedisConnection, TRANSLATION_QUEUE } from "../lib/server/queue";

async function main() {
  if (!serverEnv("REDIS_URL")) {
    console.error("REDIS_URL não configurada. Veja docs/IMPLANTACAO.md.");
    process.exit(1);
  }
  const worker = new Worker(
    TRANSLATION_QUEUE,
    async (job) => {
      const { jobId } = job.data as { jobId: string };
      console.log(`[worker] traduzindo job ${jobId}…`);
      await processTranslationJob(jobId);
      console.log(`[worker] job ${jobId} concluído.`);
    },
    { connection: getRedisConnection(), concurrency: 2 },
  );

  worker.on("failed", (job, err) => {
    console.error(`[worker] job ${job?.id} falhou: ${err.message}`);
  });
  worker.on("error", (err) => {
    console.error(`[worker] erro: ${err.message}`);
  });

  console.log("[worker] TheuzKingNovel aguardando traduções…");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
