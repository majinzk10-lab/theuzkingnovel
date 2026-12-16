import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { isAdmin } from "@/lib/server/admin";
import { hashSpecialPassword } from "@/lib/server/access";

/** Gestão do acesso ao site privado (só admin): códigos, senha especial e usuários. */
async function requireAdmin(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return null;
  return (await isAdmin(user.id)) ? user : null;
}

function randomCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const part = (n: number) =>
    Array.from({ length: n }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `TK-${part(4)}-${part(4)}`;
}

export async function GET(req: Request) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  }
  const supabase = getServiceSupabase();
  const [{ data: codes }, { data: users }, { data: setting }] = await Promise.all([
    supabase.from("invite_codes").select("*").order("created_at", { ascending: false }),
    supabase
      .from("profiles")
      .select("id, username, display_name, role, access_granted, created_at")
      .order("created_at", { ascending: true }),
    supabase.from("site_settings").select("value").eq("key", "access_password_hash").maybeSingle(),
  ]);
  return NextResponse.json({
    codes: codes ?? [],
    users: users ?? [],
    passwordSet: Boolean(setting?.value),
  });
}

export async function POST(req: Request) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as {
    action?: string;
    label?: string;
    maxUses?: number | null;
    codeId?: string;
    active?: boolean;
    password?: string;
    userId?: string;
    granted?: boolean;
  } | null;
  const supabase = getServiceSupabase();

  switch (body?.action) {
    case "createCode": {
      const { data, error } = await supabase
        .from("invite_codes")
        .insert({
          code: randomCode(),
          label: body.label?.trim() || null,
          max_uses: body.maxUses ?? null,
        })
        .select("*")
        .single();
      if (error)
        return NextResponse.json(
          { error: `Não consegui criar o código. (${error.message})` },
          { status: 500 },
        );
      return NextResponse.json({ code: data });
    }
    case "toggleCode": {
      if (!body.codeId) break;
      await supabase.from("invite_codes").update({ active: Boolean(body.active) }).eq("id", body.codeId);
      return NextResponse.json({ ok: true });
    }
    case "deleteCode": {
      if (!body.codeId) break;
      await supabase.from("invite_codes").delete().eq("id", body.codeId);
      return NextResponse.json({ ok: true });
    }
    case "setPassword": {
      if (!body.password || body.password.length < 4) {
        return NextResponse.json({ error: "A senha especial precisa de pelo menos 4 caracteres." }, { status: 400 });
      }
      await supabase
        .from("site_settings")
        .upsert({ key: "access_password_hash", value: hashSpecialPassword(body.password) });
      return NextResponse.json({ ok: true });
    }
    case "removePassword": {
      await supabase.from("site_settings").delete().eq("key", "access_password_hash");
      return NextResponse.json({ ok: true });
    }
    case "setAccess": {
      if (!body.userId) break;
      await supabase
        .from("profiles")
        .update({ access_granted: Boolean(body.granted) })
        .eq("id", body.userId);
      return NextResponse.json({ ok: true });
    }
  }
  return NextResponse.json({ error: "Ação inválida." }, { status: 400 });
}
