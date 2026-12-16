import { createHash, createHmac, timingSafeEqual } from "crypto";
import { getServiceSupabase } from "../supabase/server";
import { serverEnv } from "../env";

/**
 * Site privado: acesso liberado uma vez por código de indicação ou senha
 * especial e salvo na conta (profiles.access_granted). O cookie assinado
 * `tkn_access` deixa o middleware barrar quem não tem acesso sem consultar
 * o banco a cada página; ele é renovado a cada abertura do site.
 */
export const ACCESS_COOKIE = "tkn_access";
export const ACCESS_COOKIE_DAYS = 7;

function masterKey(): string {
  return serverEnv("CREDENTIALS_MASTER_KEY") ?? "tkn-access-fallback";
}

export function hashSpecialPassword(password: string): string {
  return createHash("sha256")
    .update(`tkn-access:${masterKey()}:${password}`)
    .digest("hex");
}

export async function hasSiteAccess(userId: string): Promise<boolean> {
  const supabase = getServiceSupabase();
  const { data: roleRow } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  if (roleRow?.role === "admin") return true;
  const { data, error } = await supabase
    .from("profiles")
    .select("access_granted")
    .eq("id", userId)
    .maybeSingle();
  if (error) return false;
  return Boolean(data?.access_granted);
}

export function signAccessCookie(userId: string): string {
  const exp = Math.floor(Date.now() / 1000) + ACCESS_COOKIE_DAYS * 24 * 3600;
  const payload = `${userId}.${exp}`;
  const sig = createHmac("sha256", masterKey()).update(payload).digest("hex");
  return `${payload}.${sig}`;
}

export function accessCookieHeader(value: string | null): string {
  const base = `${ACCESS_COOKIE}=${value ?? ""}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  return value ? `${base}; Max-Age=${ACCESS_COOKIE_DAYS * 24 * 3600}` : `${base}; Max-Age=0`;
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export async function redeemAccess(
  userId: string,
  input: { code?: string; password?: string },
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getServiceSupabase();

  // Limite de tentativas: 10 por hora por conta.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase
    .from("access_attempts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if ((count ?? 0) >= 10) {
    return { ok: false, error: "Muitas tentativas. Aguarde um pouco e tente de novo." };
  }
  await supabase.from("access_attempts").insert({ user_id: userId });

  let granted = false;
  if (input.code?.trim()) {
    const code = input.code.trim().toUpperCase();
    const { data: invite } = await supabase
      .from("invite_codes")
      .select("id, max_uses, used_count, active")
      .eq("code", code)
      .maybeSingle();
    if (
      invite?.active &&
      (invite.max_uses === null || invite.used_count < invite.max_uses)
    ) {
      await supabase
        .from("invite_codes")
        .update({ used_count: invite.used_count + 1 })
        .eq("id", invite.id);
      granted = true;
    }
  } else if (input.password) {
    const { data: setting } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "access_password_hash")
      .maybeSingle();
    if (setting?.value && safeEqual(setting.value, hashSpecialPassword(input.password))) {
      granted = true;
    }
  }

  if (!granted) {
    return { ok: false, error: "Código ou senha especial inválidos. Confira e tente de novo." };
  }
  const { error } = await supabase
    .from("profiles")
    .update({ access_granted: true })
    .eq("id", userId);
  if (error) return { ok: false, error: "Não consegui liberar o acesso agora. Tente de novo." };
  return { ok: true };
}
