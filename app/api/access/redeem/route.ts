import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/supabase/server";
import {
  accessCookieHeader,
  redeemAccess,
  signAccessCookie,
} from "@/lib/server/access";

/** Ativa o acesso da conta com código de indicação ou senha especial. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Entre na sua conta primeiro." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as {
    code?: string;
    password?: string;
  } | null;
  if (!body?.code?.trim() && !body?.password) {
    return NextResponse.json({ error: "Digite o código de indicação ou a senha especial." }, { status: 400 });
  }
  const result = await redeemAccess(user.id, body);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true });
  res.headers.set("Set-Cookie", accessCookieHeader(signAccessCookie(user.id)));
  return res;
}
