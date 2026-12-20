import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret, encryptSecret, isCryptoConfigured } from "@/lib/server/crypto";
import {
  checkKaggleImages,
  generateKaggleImage,
  kaggleEndpointHint,
  normalizeKaggleEndpoint,
} from "@/lib/server/kaggle-images";

export const maxDuration = 300;

/**
 * Endereço do gerador de imagens do notebook Kaggle do admin.
 * Só o admin vê e cadastra (pedido do Matheus em 18/12/2026: "só
 * pro meu login fazer"). O endereço fica criptografado e nunca é
 * devolvido ao navegador — só a máscara e o estado da conexão.
 */

async function requireAdmin(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  }
  const supabase = getServiceSupabase();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin") {
    return {
      error: NextResponse.json(
        { error: "O gerador do Kaggle é só do admin do site." },
        { status: 403 },
      ),
    };
  }
  return { user, supabase };
}

function providerFor(kind: string | null | undefined): string {
  return kind === "chat" ? "kaggle-chat" : "kaggle";
}

async function savedEndpoint(
  supabase: ReturnType<typeof getServiceSupabase>,
  userId: string,
  provider = "kaggle",
): Promise<string | null> {
  const { data } = await supabase
    .from("api_credentials")
    .select("encrypted_key")
    .eq("provider", provider)
    .eq("user_id", userId)
    .eq("consent", true)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  try {
    return normalizeKaggleEndpoint(decryptSecret(data.encrypted_key as string));
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if ("error" in auth && auth.error) return auth.error;
  const provider = providerFor(new URL(req.url).searchParams.get("kind"));
  const endpoint = await savedEndpoint(auth.supabase!, auth.user!.id, provider);
  if (!endpoint) return NextResponse.json({ configured: false, hint: null, connected: false });
  const health =
    provider === "kaggle-chat"
      ? { ready: false, blocked: true, model: "dolphin3" }
      : await checkKaggleImages(endpoint);
  return NextResponse.json({
    configured: true,
    hint: kaggleEndpointHint(endpoint),
    connected: health.ready,
    blocked: health.blocked,
    // Só o admin recebe o próprio endereço de volta, para o
    // navegador dele testar e gerar direto no notebook.
    endpoint,
  });
}

export async function POST(req: Request) {
  const auth = await requireAdmin(req);
  if ("error" in auth && auth.error) return auth.error;
  if (!isCryptoConfigured()) {
    return NextResponse.json(
      { error: "Servidor sem CREDENTIALS_MASTER_KEY configurada." },
      { status: 503 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    endpoint?: string;
    action?: string;
    kind?: string;
    prompt?: string;
    seed?: number | null;
    referenceImagePath?: string | null;
  };
  const provider = providerFor(body.kind);
  const { supabase, user } = auth as {
    supabase: ReturnType<typeof getServiceSupabase>;
    user: { id: string };
  };

  if (body.action === "generate") {
    // Geração pelo servidor: o túnel Pinggy mostra tela de aviso
    // para o navegador e quebra a chamada direta; o servidor fala
    // com a GPU sem esse bloqueio (medido em 20/12/2026).
    const endpoint = await savedEndpoint(supabase, user.id, provider);
    if (!endpoint) {
      return NextResponse.json(
        { error: "Nenhum endereço de GPU salvo ainda." },
        { status: 400 },
      );
    }
    const prompt = String(body.prompt ?? "").trim();
    if (!prompt) {
      return NextResponse.json({ error: "Prompt vazio." }, { status: 400 });
    }
    try {
      let referenceBase64: string | undefined;
      if (body.referenceImagePath) {
        const { data: file } = await supabase.storage
          .from("chapter-images")
          .download(body.referenceImagePath);
        if (file) {
          referenceBase64 = Buffer.from(await file.arrayBuffer()).toString("base64");
        }
      }
      const buffer = await generateKaggleImage(
        endpoint,
        prompt,
        typeof body.seed === "number" ? body.seed : undefined,
        referenceBase64,
      );
      return NextResponse.json({ image: buffer.toString("base64") });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "A GPU recusou a imagem." },
        { status: 502 },
      );
    }
  }

  if (body.action === "test") {
    const endpoint = await savedEndpoint(supabase, user.id, provider);
    if (!endpoint) {
      return NextResponse.json(
        { error: "Nenhum endereço do Kaggle salvo ainda. Cole o endereço do notebook e salve." },
        { status: 400 },
      );
    }
    const health =
      provider === "kaggle-chat"
        ? { ready: false, blocked: true, model: "dolphin3" }
        : await checkKaggleImages(endpoint);
    return NextResponse.json({
      ok: health.ready,
      connected: health.ready,
      blocked: health.blocked,
      model: health.model,
      endpoint,
    });
  }

  const endpoint = normalizeKaggleEndpoint(body.endpoint ?? "");
  if (!endpoint) {
    return NextResponse.json(
      {
        error:
          "Endereço inválido. Cole o endereço trycloudflare das imagens que aparece embaixo da célula do gerador no notebook (não o localhost).",
      },
      { status: 400 },
    );
  }
  // O servidor tenta confirmar, mas o túnel pode bloquear a
  // chamada dele (403 medido em 18/12/2026) mesmo com o notebook
  // ligado: salva mesmo assim e quem confirma de verdade é o
  // navegador do admin na hora de gerar.
  const health =
    provider === "kaggle-chat"
      ? { ready: false, blocked: true, model: "dolphin3" }
      : await checkKaggleImages(endpoint);
  // Troca o endereço anterior (cada sessão do Kaggle gera um novo).
  await supabase
    .from("api_credentials")
    .update({ revoked_at: new Date().toISOString(), consent: false })
    .eq("user_id", user.id)
    .eq("provider", provider)
    .is("revoked_at", null);
  const { error } = await supabase.from("api_credentials").insert({
    user_id: user.id,
    provider,
    encrypted_key: encryptSecret(endpoint),
    key_hint: kaggleEndpointHint(endpoint),
    consent: true,
    daily_limit: 1000,
    revoked_at: null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "kaggle_endpoint_saved",
    entity_type: "api_credential",
    metadata: { provider },
  });
  return NextResponse.json({
    ok: true,
    connected: health.ready,
    blocked: health.blocked,
    hint: kaggleEndpointHint(endpoint),
    endpoint,
  });
}

export async function DELETE(req: Request) {
  const auth = await requireAdmin(req);
  if ("error" in auth && auth.error) return auth.error;
  const provider = providerFor(new URL(req.url).searchParams.get("kind"));
  const { error } = await auth
    .supabase!.from("api_credentials")
    .update({ revoked_at: new Date().toISOString(), consent: false })
    .eq("user_id", auth.user!.id)
    .eq("provider", provider)
    .is("revoked_at", null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
