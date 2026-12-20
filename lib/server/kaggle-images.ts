/**
 * Gerador de imagens na GPU do Kaggle do Matheus (Animagine XL 3.1
 * rodando no notebook dele, exposto por túnel trycloudflare).
 * Pedido dele em 18/12/2026: usar o notebook para gerar as imagens
 * das cenas do TK NOVELS, só no login dele (admin).
 *
 * O endereço do túnel fica guardado criptografado e só volta
 * para o navegador do próprio admin: o túnel bloqueia chamadas
 * de servidor (403 medido em 18/12/2026), então quem gera é o
 * aparelho dele, direto no notebook (como na Theuz AI), e o
 * servidor guarda cada imagem pronta. Sem fila: o notebook gera
 * uma imagem por vez.
 */

export const KAGGLE_IMAGE_MODEL = "Animagine XL 3.1 (Kaggle, minha GPU)";

const NEGATIVE_PROMPT =
  "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, 3d, cgi, render, flat colors, monochrome, washed out, pale, watercolor, korean manhwa, webtoon";

/**
 * Aceita só endereços de túnel trycloudflare em HTTPS (o formato
 * que o notebook imprime). Isso evita colar localhost ou um
 * endereço qualquer por engano. Devolve o endereço normalizado
 * (sem barra no fim) ou null se não for válido.
 */
export function normalizeKaggleEndpoint(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (
    !/^[a-z0-9-]+\.trycloudflare\.com$/i.test(url.hostname) &&
    !/^[a-z0-9.-]+\.free\.pinggy\.net$/i.test(url.hostname) &&
    !/^[a-z0-9.-]+\.serveousercontent\.com$/i.test(url.hostname) &&
    !/^[a-z0-9.-]+\.app\.lhr\.life$/i.test(url.hostname)
  )
    return null;
  return `https://${url.hostname.toLowerCase()}`;
}

/** Máscara curta do endereço para exibir sem revelar o túnel. */
export function kaggleEndpointHint(endpoint: string): string {
  // key_hint tem limite de 12 caracteres no banco (constraint da 0001).
  const host = endpoint.replace(/^https:\/\//, "");
  const first = host.split("-")[0] ?? "";
  return `${first.slice(0, 8)}…`;
}

export interface KaggleHealth {
  ready: boolean;
  model: string;
  /**
   * true quando o túnel recusou a chamada do servidor (403 do
   * Cloudflare, medido em 18/12/2026): o notebook pode estar
   * ligado mesmo assim — quem confirma de verdade é o navegador
   * do admin, que gera as imagens direto (como na Theuz AI).
   */
  blocked: boolean;
}

/** Testa se o notebook responde (best-effort a partir do servidor). */
export async function checkKaggleImages(endpoint: string): Promise<KaggleHealth> {
  const res = await fetch(`${endpoint}/health`, {
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!res) return { ready: false, model: "", blocked: false };
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ready: false, model: "", blocked: res.status === 403 && /blocked/i.test(text) };
  }
  const json = (await res.json().catch(() => null)) as {
    ready?: boolean;
    model?: string;
  } | null;
  return {
    ready: Boolean(json?.ready),
    model: json?.model ?? "animagine-xl-3.1",
    blocked: false,
  };
}

/**
 * Gera uma imagem no notebook e devolve o PNG validado. A GPU gera
 * uma por vez; o tempo limite é generoso porque a rota do site
 * roda com maxDuration alto e gera no máximo 2 imagens por chamada.
 */
export async function generateKaggleImage(
  endpoint: string,
  prompt: string,
  seed?: number,
  referenceImageBase64?: string,
): Promise<Buffer> {
  const res = await fetch(`${endpoint}/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      negative_prompt: NEGATIVE_PROMPT,
      width: 832,
      height: 1216,
      steps: 30,
      guidance: 6,
      ...(seed != null ? { seed } : {}),
      ...(referenceImageBase64
        ? { reference_image: referenceImageBase64, ip_scale: 0.45 }
        : {}),
    }),
    signal: AbortSignal.timeout(240_000),
  }).catch((err) => {
    throw new Error(
      `Não consegui falar com o notebook do Kaggle (${err instanceof Error ? err.message : "falha de rede"}). Ele pode ter desligado — religue e tente de novo.`,
    );
  });
  const json = (await res.json().catch(() => null)) as {
    image?: string;
    error?: string;
  } | null;
  if (!res.ok || !json?.image) {
    throw new Error(
      `O gerador do notebook recusou a imagem (${res.status})${json?.error ? `: ${json.error}` : ""}`,
    );
  }
  const base64 = json.image.replace(/^data:image\/[a-z]+;base64,/i, "");
  const buffer = Buffer.from(base64, "base64");
  const isPng =
    buffer.length > 4 &&
    buffer[0] === 0x89 &&
    buffer.toString("ascii", 1, 4) === "PNG";
  const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8;
  if (buffer.length < 20_000 || (!isPng && !isJpeg)) {
    throw new Error("A imagem gerada no notebook não é válida.");
  }
  return buffer;
}
