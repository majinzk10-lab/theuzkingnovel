import {
  sanitizeScenePrompt,
  type CharacterAppearance,
} from "./translation-core";

/**
 * Gerador anime especialista: AI Horde com o modelo Animagine XL
 * (grátis, fila da comunidade). Sem chave usa a chave anônima
 * (fila lenta); com a chave gratuita do usuário, a prioridade
 * melhora. As gerações são assíncronas: envia, consulta e baixa.
 */

const HORDE_BASE = "https://aihorde.net/api/v2";
export const HORDE_ANONYMOUS_KEY = "0000000000";
export const HORDE_MODEL = "Animagine XL";
/**
 * Modelos anime aceitos na fila: o Horde entrega o pedido ao
 * primeiro trabalhador livre entre eles. Só o Animagine XL tinha 1
 * trabalhador e fila longa (17/12/2026); com vários modelos anime
 * a espera cai de dezenas de minutos para poucos minutos.
 */
export const HORDE_MODELS = [
  "Animagine XL",
  "AMPonyXL",
  "WAI-ANI-NSFW-PONYXL",
  "Flat-2D Animerge",
];

const NEGATIVE_PROMPT =
  "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, photorealistic, realistic, 3d, photo";

function hordeHeaders(apiKey: string): HeadersInit {
  return {
    apikey: apiKey,
    "Content-Type": "application/json",
    "Client-Agent": "TKNovels:1.0:theuzking",
  };
}

/**
 * Prompt no formato do Animagine XL: tags de qualidade na frente,
 * cena fiel ao texto e aparência salva dos personagens dentro da
 * descrição. Estilo anime 2D é do próprio modelo.
 */
export function animaginePrompt(
  scenePrompt: string,
  characters: CharacterAppearance[] = [],
  locationDescription = "",
): string {
  const scene = sanitizeScenePrompt(scenePrompt);
  // Aparências fixas logo no começo do prompt: o modelo ancora a
  // identidade de cada personagem antes de ler a ação da cena.
  const cast = characters
    .slice(0, 3)
    .map((c) => `${c.name}: ${sanitizeScenePrompt(c.appearance).slice(0, 220)}`)
    .join("; ");
  const place = locationDescription
    ? ` Setting — ${sanitizeScenePrompt(locationDescription).slice(0, 260)}.`
    : "";
  const body = cast ? `${cast}. ${scene}.${place}` : `${scene}.${place}`;
  // Estilo do dono (20/12/2026, pelas imagens de referência dele):
  // mangá/anime semi-realista colorido, traço limpo, pele brilhante.
  return `masterpiece, best quality, newest, absurdres, highres, ultra-detailed, semi-realistic anime, japanese manga anime art style, clean lineart, glossy skin with shiny highlights, detailed hair strands, vibrant saturated colors, intricate details, soft bright lighting, ${body} Sharp focus, detailed eyes, beautiful detailed face and hair, expressive faces, detailed background, full scene composition.`.slice(
    0,
    1300,
  );
}

export interface HordeSubmitResult {
  id: string;
  kudos: number;
}

export async function submitHordeImage(
  apiKey: string,
  prompt: string,
  seed?: number,
): Promise<HordeSubmitResult> {
  const res = await fetch(`${HORDE_BASE}/generate/async`, {
    method: "POST",
    headers: hordeHeaders(apiKey),
    body: JSON.stringify({
      prompt,
      params: {
        width: 832,
        height: 1216,
        steps: 24,
        cfg_scale: 7,
        sampler_name: "k_euler_a",
        negative_prompt: NEGATIVE_PROMPT,
        ...(seed != null ? { seed: String(seed) } : {}),
      },
      models: HORDE_MODELS,
      nsfw: true,
      censor_nsfw: false,
      r2: true,
      shared: false,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const json = (await res.json().catch(() => null)) as {
    id?: string;
    kudos?: number;
    message?: string;
  } | null;
  if (!res.ok || !json?.id) {
    throw new Error(
      `AI Horde recusou o pedido (${res.status})${json?.message ? `: ${json.message}` : ""}`,
    );
  }
  return { id: json.id, kudos: json.kudos ?? 0 };
}

export interface HordeCheck {
  done: boolean;
  faulted: boolean;
  waitTimeSeconds: number;
  queuePosition: number;
  /** true quando o job não existe mais (expirou). */
  missing: boolean;
}

export async function checkHordeImage(
  apiKey: string,
  hordeId: string,
): Promise<HordeCheck> {
  const res = await fetch(`${HORDE_BASE}/generate/check/${hordeId}`, {
    headers: hordeHeaders(apiKey),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) {
    return { done: false, faulted: true, waitTimeSeconds: 0, queuePosition: 0, missing: true };
  }
  if (!res.ok) throw new Error(`AI Horde check falhou (${res.status})`);
  const json = (await res.json()) as {
    done?: boolean;
    faulted?: boolean;
    wait_time?: number;
    queue_position?: number;
  };
  return {
    done: Boolean(json.done),
    faulted: Boolean(json.faulted),
    waitTimeSeconds: json.wait_time ?? 0,
    queuePosition: json.queue_position ?? 0,
    missing: false,
  };
}

export interface HordeResult {
  imageUrl: string;
  censored: boolean;
  model: string;
}

export async function fetchHordeResult(
  apiKey: string,
  hordeId: string,
): Promise<HordeResult | null> {
  const res = await fetch(`${HORDE_BASE}/generate/status/${hordeId}`, {
    headers: hordeHeaders(apiKey),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => null)) as {
    generations?: Array<{ img?: string; censored?: boolean; model?: string }>;
  } | null;
  const gen = json?.generations?.[0];
  if (!gen?.img) return null;
  return {
    imageUrl: gen.img,
    censored: Boolean(gen.censored),
    model: gen.model ?? HORDE_MODEL,
  };
}

/**
 * Comprime a imagem gerada antes de guardar (pedido do dono em
 * 18/12/2026: menos memória no Supabase com a mesma qualidade):
 * WebP qualidade 82 (esforço 6) em 832px — medido em ~metade do
 * tamanho do JPEG 80 sem perda visível em anime. Se o WebP falhar
 * ou não encolher, cai para JPEG 80; se tudo falhar, guarda o
 * original.
 */
export async function compressHordeImage(
  image: Buffer,
): Promise<{ buffer: Buffer; ext: string; contentType: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const webp = await sharp(image)
      .resize({ width: 832, withoutEnlargement: true })
      .webp({ quality: 82, effort: 6 })
      .toBuffer();
    if (webp.length >= 12_000 && webp.length < image.length) {
      return { buffer: webp, ext: "webp", contentType: "image/webp" };
    }
    const jpeg = await sharp(image)
      .resize({ width: 832, withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
    if (jpeg.length >= 15_000 && jpeg.length < image.length) {
      return { buffer: jpeg, ext: "jpg", contentType: "image/jpeg" };
    }
  } catch {
    // segue com o arquivo original
  }
  const { ext, contentType } = hordeImageExtension(image);
  return { buffer: image, ext, contentType };
}

/** Baixa a imagem gerada (WebP) e valida o formato. */
export async function downloadHordeImage(url: string): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Download da imagem falhou (${res.status})`);
  const buffer = Buffer.from(await res.arrayBuffer());
  const isWebp =
    buffer.length > 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";
  const isJpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8;
  const isPng =
    buffer.length > 4 &&
    buffer[0] === 0x89 &&
    buffer.toString("ascii", 1, 4) === "PNG";
  if (buffer.length < 20_000 || (!isWebp && !isJpeg && !isPng)) {
    throw new Error("A imagem baixada não é válida.");
  }
  return buffer;
}

export function hordeImageExtension(buffer: Buffer): { ext: string; contentType: string } {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  if (buffer.length >= 4 && buffer[0] === 0x89) {
    return { ext: "png", contentType: "image/png" };
  }
  return { ext: "webp", contentType: "image/webp" };
}
