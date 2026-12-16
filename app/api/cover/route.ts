import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/server/crypto";
import * as nvidia from "@/lib/server/nvidia";
import { coverPrompt } from "@/lib/server/translation-core";

/** Gera capa com IA — só NVIDIA imagens (FLUX), chaves doadas revezando. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { novelId?: string };
  if (!body.novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase.from("novels").select("*").eq("id", body.novelId).maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  // Capa só o dono da obra ou o admin alteram. Obra travada pelo
  // admin (ele arrumou capa/sinopse/tags): só o admin mexe.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && novel.owner_id !== user.id) {
    return NextResponse.json(
      { error: "Só o dono da obra ou o admin podem alterar a capa." },
      { status: 403 },
    );
  }
  if (!isAdmin && novel.admin_locked) {
    return NextResponse.json(
      { error: "Esta obra foi arrumada pelo admin e está travada: só ele pode alterar a capa." },
      { status: 403 },
    );
  }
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
    return NextResponse.json(
      { error: "Nenhuma chave NVIDIA disponível. Cadastre a sua em Tradução (menu ⋮)." },
      { status: 400 },
    );
  }
  let lastError = "";
  for (const credential of candidates) {
    try {
      const apiKey = decryptSecret(credential.encrypted_key as string);
      const image = await nvidia.generateImage(apiKey, coverPrompt(novel.title, novel.synopsis));
      const path = `${novel.owner_id}/${novel.id}.jpg`;
      const { error } = await supabase.storage
        .from("covers")
        .upload(path, Buffer.from(image.base64, "base64"), {
          contentType: "image/jpeg",
          upsert: true,
        });
      if (error) throw new Error(error.message);
      const { data: pub } = supabase.storage.from("covers").getPublicUrl(path);
      const url = `${pub.publicUrl}?v=${Date.now()}`;
      await supabase.from("novels").update({ cover_url: url }).eq("id", novel.id);
      return NextResponse.json({ coverUrl: url, provider: "nvidia" });
    } catch (err) {
      lastError = err instanceof Error ? err.message : "falhou";
    }
  }
  return NextResponse.json(
    { error: `A NVIDIA não gerou a capa agora. Tente de novo em alguns minutos. (${lastError.slice(0, 160)})` },
    { status: 502 },
  );
}
