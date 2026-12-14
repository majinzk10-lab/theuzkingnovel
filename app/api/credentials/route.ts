import { NextResponse } from "next/server";
import { encryptSecret, isCryptoConfigured, keyHint } from "@/lib/server/crypto";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/**
 * Chave NVIDIA do usuário: cadastrada criptografada (AES-GCM),
 * exibida só mascarada, revogável a qualquer momento.
 * A chave pura nunca é devolvida nem logada.
 */

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const supabase = getServiceSupabase();
  const { data } = await supabase
    .from("api_credentials")
    .select("key_hint, consent, daily_limit, revoked_at, created_at")
    .eq("user_id", user.id)
    .eq("provider", "nvidia")
    .maybeSingle();
  return NextResponse.json({
    configured: Boolean(data && !data.revoked_at),
    hint: data?.key_hint ?? null,
    consent: data?.consent ?? false,
    dailyLimit: data?.daily_limit ?? null,
    revoked: Boolean(data?.revoked_at),
  });
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  if (!isCryptoConfigured()) {
    return NextResponse.json(
      { error: "Servidor sem CREDENTIALS_MASTER_KEY configurada." },
      { status: 503 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    apiKey?: string;
    consent?: boolean;
    dailyLimit?: number | null;
  };
  const apiKey = body.apiKey?.trim() ?? "";
  if (apiKey.length < 20) {
    return NextResponse.json({ error: "Chave NVIDIA inválida." }, { status: 400 });
  }
  if (!body.consent) {
    return NextResponse.json(
      { error: "É preciso consentir com o uso da sua chave nas suas traduções." },
      { status: 400 },
    );
  }
  const supabase = getServiceSupabase();
  const { error } = await supabase.from("api_credentials").upsert(
    {
      user_id: user.id,
      provider: "nvidia",
      encrypted_key: encryptSecret(apiKey),
      key_hint: keyHint(apiKey),
      consent: true,
      daily_limit: body.dailyLimit ?? 100,
      revoked_at: null,
    },
    { onConflict: "user_id,provider" },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "api_credential_saved",
    entity_type: "api_credential",
    metadata: { provider: "nvidia" },
  });
  return NextResponse.json({ ok: true, hint: keyHint(apiKey) });
}

export async function DELETE(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const supabase = getServiceSupabase();
  const { error } = await supabase
    .from("api_credentials")
    .update({ revoked_at: new Date().toISOString(), consent: false })
    .eq("user_id", user.id)
    .eq("provider", "nvidia");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "api_credential_revoked",
    entity_type: "api_credential",
    metadata: { provider: "nvidia" },
  });
  return NextResponse.json({ ok: true });
}
