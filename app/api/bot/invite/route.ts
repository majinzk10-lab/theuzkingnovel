import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { getServiceSupabase } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/env";

/**
 * Robô do Telegram pede um código de indicação de uso único para quem
 * solicitou acesso. Autenticação: segredo compartilhado no cabeçalho
 * x-bot-secret (variável BOT_SECRET na Vercel).
 */
function secretOk(req: Request): boolean {
  const expected = serverEnv("BOT_SECRET");
  const got = req.headers.get("x-bot-secret") ?? "";
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

function randomCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const part = (n: number) =>
    Array.from({ length: n }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
  return `TK-${part(4)}-${part(4)}`;
}

export async function POST(req: Request) {
  if (!secretOk(req)) {
    return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { label?: string } | null;
  const supabase = getServiceSupabase();
  const { data, error } = await supabase
    .from("invite_codes")
    .insert({
      code: randomCode(),
      label: body?.label?.trim()?.slice(0, 80) || "Telegram",
      max_uses: 1,
    })
    .select("code")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "Não consegui criar o código." }, { status: 500 });
  }
  return NextResponse.json({ code: data.code });
}
