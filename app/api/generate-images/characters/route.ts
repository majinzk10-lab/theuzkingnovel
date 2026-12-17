import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { characterNameKey } from "@/lib/server/translation-core";

/**
 * Aparências salvas dos personagens da obra (usadas pela IA de
 * imagens para manter o mesmo visual). Dono/admin veem e podem
 * corrigir a descrição de um personagem.
 */

async function authorize(req: Request, novelId: string) {
  const user = await getUserFromRequest(req);
  if (!user) return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase.from("novels").select("*").eq("id", novelId).maybeSingle();
  if (!novel) return { error: NextResponse.json({ error: "Obra não encontrada." }, { status: 404 }) };
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && novel.owner_id !== user.id) {
    return {
      error: NextResponse.json(
        { error: "Só o dono da obra ou o admin podem ver os personagens salvos." },
        { status: 403 },
      ),
    };
  }
  if (!isAdmin && novel.admin_locked) {
    return {
      error: NextResponse.json(
        { error: "Esta obra foi arrumada pelo admin e está travada." },
        { status: 403 },
      ),
    };
  }
  return { user, novel, supabase };
}

export async function GET(req: Request) {
  const novelId = new URL(req.url).searchParams.get("novelId");
  if (!novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });
  const auth = await authorize(req, novelId);
  if ("error" in auth && auth.error) return auth.error;
  const { data } = await auth.supabase!
    .from("novel_characters")
    .select("id, name, appearance")
    .eq("novel_id", novelId)
    .order("name", { ascending: true });
  return NextResponse.json({ characters: data ?? [] });
}

export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    name?: string;
    appearance?: string;
  };
  if (!body.novelId || !body.name || !body.appearance?.trim()) {
    return NextResponse.json({ error: "Informe obra, personagem e aparência." }, { status: 400 });
  }
  const auth = await authorize(req, body.novelId);
  if ("error" in auth && auth.error) return auth.error;
  const { error } = await auth.supabase!.from("novel_characters").upsert(
    {
      novel_id: body.novelId,
      name: body.name.trim(),
      name_key: characterNameKey(body.name),
      appearance: body.appearance.trim(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "novel_id,name_key" },
  );
  if (error) {
    return NextResponse.json({ error: "Não consegui salvar a aparência." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
