import { NextResponse } from "next/server";
import { importFromUrl } from "@/lib/server/url-import";
import { getUserFromRequest } from "@/lib/supabase/server";

/** Prévia de importação por link (site público/livre). Não publica nada. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { url?: string };
  if (!body.url?.trim()) {
    return NextResponse.json({ error: "Cole o link da obra." }, { status: 400 });
  }
  try {
    const result = await importFromUrl(body.url.trim());
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao ler o link." },
      { status: 422 },
    );
  }
}
