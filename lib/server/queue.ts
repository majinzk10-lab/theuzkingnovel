import { Queue } from "bullmq";
import IORedis from "ioredis";

import { serverEnv } from "../env";

/**
 * Fila de tradução (BullMQ + Redis) para traduzir com a tela fechada.
 * Sem REDIS_URL, enqueue retorna false e os jobs ficam "queued" no banco
 * — a interface avisa honestamente que o worker não está configurado.
 * Alternativa documentada em docs/IMPLANTACAO.md: rodar o worker em
 * qualquer processo contínuo (Railway/Render/VPS) apontando para o
 * mesmo Redis e Supabase.
 */

export const TRANSLATION_QUEUE = "translation";

let queue: Queue | null = null;

export function isQueueConfigured(): boolean {
  return Boolean(serverEnv("REDIS_URL"));
}

export function getRedisConnection(): IORedis {
  const url = serverEnv("REDIS_URL");
  if (!url) throw new Error("REDIS_URL não configurada.");
  return new IORedis(url, { maxRetriesPerRequest: null });
}

export function getTranslationQueue(): Queue | null {
  if (!isQueueConfigured()) return null;
  if (!queue) {
    queue = new Queue(TRANSLATION_QUEUE, { connection: getRedisConnection() });
  }
  return queue;
}

export async function enqueueTranslation(jobId: string): Promise<boolean> {
  const q = getTranslationQueue();
  if (!q) return false;
  await q.add(
    "translate-chapter",
    { jobId },
    {
      jobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 15000 },
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  );
  return true;
}
