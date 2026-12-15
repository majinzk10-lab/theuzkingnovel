/**
 * Gerador de imagem gratuito (Pollinations), sem chave.
 * Reserva para quando o FLUX/NVIDIA devolve imagem preta (filtro)
 * ou falha: garante ilustração colorida nos capítulos.
 */
export async function generateFreeImage(
  prompt: string,
): Promise<{ base64: string; model: string }> {
  const seed = Math.floor(Math.random() * 1_000_000);
  const url =
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?width=1024&height=1024&nologo=true&seed=${seed}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) {
    throw new Error(`Gerador gratuito respondeu HTTP ${res.status}.`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 20_000) {
    throw new Error("Gerador gratuito devolveu imagem vazia/preta.");
  }
  return { base64: buf.toString("base64"), model: "Pollinations (grátis)" };
}
