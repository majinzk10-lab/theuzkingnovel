/**
 * Geração de imagens gratuita via Pollinations (sem chave).
 *
 * Testado em 17/12/2026: gera em ~5s (665x886, JPEG), estilo anime
 * realista colorido com prompt certo e aceita cenas adultas (+18).
 * Limites do plano gratuito sem chave: 1 imagem a cada 45s por rede
 * (erro FREE_LIMIT com "Retry after Ns") e marca d'água
 * "pollinations.ai" no canto inferior direito da imagem.
 */

const BASE = "https://image.pollinations.ai/prompt";

export class PollinationsRateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(`Pollinations no limite gratuito; tente de novo em ${retryAfterSeconds}s.`);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** Extrai os segundos de espera da mensagem de limite do Pollinations. */
export function parseFreeLimitRetry(text: string): number | null {
  const match = text.match(/Retry after (\d+)s/i);
  if (!match) return null;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function isJpeg(buf: Buffer): boolean {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

/**
 * Gera uma imagem e devolve o JPEG. Em limite gratuito, lança
 * PollinationsRateLimitError com os segundos de espera — quem chama
 * decide aguardar ou devolver o controle (a rota tem orçamento de
 * tempo curto por chamada).
 */
export async function generatePollinationsImage(
  prompt: string,
  fixedSeed?: number,
): Promise<Buffer> {
  const seed = fixedSeed ?? Math.floor(Math.random() * 1_000_000);
  const url =
    `${BASE}/${encodeURIComponent(prompt)}` +
    `?width=768&height=1024&model=flux&nologo=true&seed=${seed}` +
    `&negative=${encodeURIComponent("photorealistic, realistic, semi-realistic, 3d render, photo, cgi")}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  const buf = Buffer.from(await res.arrayBuffer());
  if (isJpeg(buf) && buf.length >= 20_000) return buf;
  const text = buf.toString("utf8");
  const retry = parseFreeLimitRetry(text);
  if (retry !== null || res.status === 402 || res.status === 429) {
    throw new PollinationsRateLimitError(retry ?? 45);
  }
  throw new Error(
    `Pollinations não gerou a imagem (HTTP ${res.status}): ${text.slice(0, 160)}`,
  );
}
