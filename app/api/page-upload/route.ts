import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/** URLs assinadas para subir páginas (CBZ) direto ao Storage, sem limite de corpo. */
export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { exts?: string[] };
  const exts = (body.exts ?? []).slice(0, 2000);
  if (exts.length === 0) {
    return NextResponse.json({ error: "Nenhuma página." }, { status: 400 });
  }
  const supabase = getServiceSupabase();
  const batch = randomUUID();
  const uploads = [];
  for (let i = 0; i < exts.length; i++) {
    const ext = ["jpg", "jpeg", "png", "webp", "avif"].includes(exts[i])
      ? exts[i]
      : "jpg";
    const path = `uploads/${user.id}/${batch}/${i}.${ext}`;
    const { data, error } = await supabase.storage
      .from("chapter-images")
      .createSignedUploadUrl(path);
    if (error || !data) {
      return NextResponse.json(
        { error: `Falha ao preparar upload: ${error?.message}` },
        { status: 500 },
      );
    }
    uploads.push({ path, token: data.token, signedUrl: data.signedUrl });
  }
  return NextResponse.json({ uploads });
}
