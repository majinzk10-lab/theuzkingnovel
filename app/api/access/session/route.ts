import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/supabase/server";
import {
  accessCookieHeader,
  hasSiteAccess,
  signAccessCookie,
} from "@/lib/server/access";

/** Sincroniza o cookie de acesso com o estado salvo na conta. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    const res = NextResponse.json({ access: false });
    res.headers.set("Set-Cookie", accessCookieHeader(null));
    return res;
  }
  const access = await hasSiteAccess(user.id);
  const res = NextResponse.json({ access });
  res.headers.set(
    "Set-Cookie",
    accessCookieHeader(access ? signAccessCookie(user.id) : null),
  );
  return res;
}
