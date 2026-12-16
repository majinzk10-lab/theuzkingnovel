import { NextResponse, type NextRequest } from "next/server";

/**
 * Site privado: sem o cookie de acesso assinado (liberado uma vez por
 * código de indicação ou senha especial e salvo na conta), a pessoa fica
 * na tela de acesso e não vê o site.
 */
const PUBLIC_PATHS = [
  "/acesso",
  "/entrar",
  "/cadastro",
  "/recuperar",
  "/nova-senha",
  "/termos",
  "/privacidade",
  "/direitos",
  "/api/access",
  "/api/bot",
];

function masterKey(): string {
  return (
    process.env.CREDENTIALS_MASTER_KEY ??
    process.env.credentials_master_key ??
    "tkn-access-fallback"
  );
}

async function validAccessCookie(req: NextRequest): Promise<boolean> {
  const raw = req.cookies.get("tkn_access")?.value;
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 3) return false;
  const [userId, expRaw, sig] = parts;
  const exp = Number(expRaw);
  if (!userId || !Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(masterKey()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(`${userId}.${expRaw}`),
    );
    const expected = [...new Uint8Array(mac)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return expected === sig;
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }
  if (await validAccessCookie(req)) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "Acesso ao site não liberado para esta conta." },
      { status: 403 },
    );
  }
  const url = req.nextUrl.clone();
  url.pathname = "/acesso";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|logo.svg|icons/|robots.txt|sitemap.xml).*)",
  ],
};

// Robô do Telegram: /api/bot usa BOT_SECRET (variável na Vercel).
