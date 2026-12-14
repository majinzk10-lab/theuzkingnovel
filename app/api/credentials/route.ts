import { NextResponse } from "next/server";
import { encryptSecret, isCryptoConfigured, keyHint } from "@/lib/server/crypto";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isProvider, PROVIDER_LABEL, PROVIDERS, type Provider } from "@/lib/providers";

/**
 * Chaves de IA do usuário (NVIDIA e/ou Gemini): cadastradas criptografadas
 * (AES-GCM), exibidas só mascaradas, revogáveis a qualquer momento.
 * A chave pura nunca é devolvida nem logada.
 */

interface CredentialRow {
  id?: string;
  provider: string;
  key_hint: string | null;
  consent: boolean;
  daily_limit: number | null;
  revoked_at: string | null;
}

function statusOf(row: CredentialRow | undefined) {
  return {
    configured: Boolean(row && !row.revoked_at),
    hint: row?.key_hint ?? null,
    consent: row?.consent ?? false,
    dailyLimit: row?.daily_limit ?? null,
    revoked: Boolean(row?.revoked_at),
  };
}

export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const supabase = getServiceSupabase();
  const { data } = await supabase
    .from("api_credentials")
    .select("id, provider, key_hint, consent, daily_limit, revoked_at, created_at")
    .eq("user_id", user.id);
  const rows = (data ?? []) as CredentialRow[];
  const byProvider = Object.fromEntries(
    PROVIDERS.map((provider) => [
      provider,
      statusOf(rows.find((r) => r.provider === provider)),
    ]),
  ) as Record<Provider, ReturnType<typeof statusOf>>;
  const keys = rows
    .filter((r) => !r.revoked_at)
    .map((r) => ({ id: r.id, provider: r.provider, hint: r.key_hint }));
  // Campos no topo = NVIDIA, para clientes antigos não quebrarem.
  return NextResponse.json({ ...byProvider.nvidia, providers: byProvider, keys });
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
    provider?: string;
  };
  const provider: Provider = isProvider(body.provider) ? body.provider : "nvidia";
  const label = PROVIDER_LABEL[provider];
  const apiKey = body.apiKey?.trim() ?? "";
  // Validação leve de formato por provedor (sem chamar o provedor).
  const looksValid =
    provider === "nvidia"
      ? apiKey.length >= 20
      : apiKey.length >= 20 && !/\s/.test(apiKey);
  if (!looksValid) {
    return NextResponse.json({ error: `Chave ${label} inválida.` }, { status: 400 });
  }
  if (!body.consent) {
    return NextResponse.json(
      { error: "É preciso consentir com o uso da sua chave nas suas traduções." },
      { status: 400 },
    );
  }
  const supabase = getServiceSupabase();
  // Chaves ilimitadas: cada cadastro adiciona uma chave nova (doação
  // para a fila da comunidade incluída, com o consentimento dado).
  const { error } = await supabase.from("api_credentials").insert({
    user_id: user.id,
    provider,
    encrypted_key: encryptSecret(apiKey),
    key_hint: keyHint(apiKey),
    consent: true,
    daily_limit: body.dailyLimit ?? 1000,
    revoked_at: null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "api_credential_saved",
    entity_type: "api_credential",
    metadata: { provider },
  });
  return NextResponse.json({ ok: true, provider, hint: keyHint(apiKey) });
}

export async function DELETE(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    provider?: string;
    id?: string;
  };
  const url = new URL(req.url);
  const rawProvider = body.provider ?? url.searchParams.get("provider") ?? undefined;
  const provider: Provider = isProvider(rawProvider) ? rawProvider : "nvidia";
  const supabase = getServiceSupabase();
  let query = supabase
    .from("api_credentials")
    .update({ revoked_at: new Date().toISOString(), consent: false })
    .eq("user_id", user.id)
    .eq("provider", provider);
  if (body.id) query = query.eq("id", body.id);
  const { error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "api_credential_revoked",
    entity_type: "api_credential",
    metadata: { provider },
  });
  return NextResponse.json({ ok: true, provider });
}
