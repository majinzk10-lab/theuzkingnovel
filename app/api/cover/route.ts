import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/server/crypto";
import * as nvidia from "@/lib/server/nvidia";
import { coverPrompt } from "@/lib/server/translation-core";

/** Gera capa com IA (NVIDIA, chaves doadas) para a obra. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { novelId?: string };
  if (!body.novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase.from("novels").select("*").eq("id", body.novelId).maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  const { data: credentials } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("provider", "nvidia")
    .eq("consent", true)
    .is("revoked_at", null)
    .order("last_used_at", { ascending: true, nullsFirst: true });
  const candidates = [
    ...(credentials ?? []).filter((c) => c.user_id === user.id),
    ...(credentials ?? []).filter((c) => c.user_id !== user.id),
  ];
  if (candidates.length === 0) {
    return NextResponse.json({ error: "Nenhuma chave NVIDIA disponível. Cadastre a sua em Capa com IA." }, { status: 400 });
  }
  let lastError = "";
  for (const credential of candidates) {
    try {
      const apiKey = decryptSecret(credential.encrypted_key as string);
      const image = await nvidia.generateImage(apiKey, coverPrompt(novel.title, novel.synopsis));
      const path = `${novel.owner_id}/${novel.id}.jpg`;
      const { error } = await supabase.storage.from("covers").upload(path, Buffer.from(image.base64, "base64"), { contentType: "image/jpeg", upsert: true });
      if (error) throw new Error(error.message);
      const { data: pub } = supabase.storage.from("covers").getPublicUrl(path);
      const url = `${pub.publicUrl}?v=${Date.now()}`;
      await supabase.from("novels").update({ cover_url: url }).eq("id", novel.id);
      return NextResponse.json({ coverUrl: url });
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falhou";
    }
  }
  return NextResponse.json({ error: "Nenhuma chave NVIDIA disponível. Cadastre a sua em Capa com IA." }, { status: 400 });
  }
  let lastError = "";
  for (const credential of candidates) {
    try {
      const apiKey = decryptSecret(credential.encrypted_key as string);
      const image = await nvidia.generateImage(apiKey, coverPrompt(novel.title, novel.synopsis));
      const path = `${novel.owner_id}/${novel.id}.jpg`;
      const { error } = await supabase.storage.from("covers").upload(path, Buffer.from(image.base64, "base64"), { contentType: "image/jpeg", upsert: true });
      if (error) throw new Error(error.message);
      const { data: pub } = supabase.storage.from("covers").getPublicUrl(path);
      const url = `${pub.publicUrl}?v=${Date.now()}`;
      await supabase.from("novels").update({ cover_url: url }).eq("id", novel.id);
      return NextResponse.json({ coverUrl: url });
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falhou";
    }
  }
  // Reserva: Gemini, se houver chave cadastrada.
  const { data: geminiCreds } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("provider", "gemini")
    .eq("consent", true)
    .is("revoked_at", null);
  for (const credential of geminiCreds ?? []) {
    try {
      const apiKey = decryptSecret(credential.encrypted_key as string);
      const image = await gemini.generateImage(apiKey, coverPrompt(novel.title, novel.synopsis));
      const path = `${novel.owner_id}/${novel.id}.jpg`;
      const { error } = await supabase.storage.from("covers").upload(path, Buffer.from(image.base64, "base64"), { contentType: "image/jpeg", upsert: true });
      if (error) throw new Error(error.message);
      const { data: pub } = supabase.storage.from("covers").getPublicUrl(path);
      const url = `${pub.publicUrl}?v=${Date.now()}`;
      await supabase.from("novels").update({ cover_url: url }).eq("id", novel.id);
      return NextResponse.json({ coverUrl: url });
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falhou";
    }
  }
  return NextResponse.json({ error: `Não consegui gerar a capa agora. Tente de novo em alguns minutos. (${lastError.slice(0, 160)})` }, { status: 502 });
}
