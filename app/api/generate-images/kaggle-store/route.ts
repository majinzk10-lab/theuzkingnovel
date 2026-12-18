import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { compressHordeImage } from "@/lib/server/horde";
import { KAGGLE_IMAGE_MODEL } from "@/lib/server/kaggle-images";

/**
 * Guarda uma imagem gerada na GPU do Kaggle do admin. O navegador
 * dele gera direto no notebook (o túnel bloqueia chamadas de
 * servidor) e manda a imagem para cá; o servidor valida, comprime
 * e guarda no capítulo, igual às imagens da fila. Só o admin.
 */

export const maxDuration = 120;

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const supabase = getServiceSupabase();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin") {
    return NextResponse.json(
      { error: "As imagens do Kaggle são só do admin do site." },
      { status: 403 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    chapterId?: string;
    paragraphIndex?: number;
    prompt?: string;
    image?: string;
  };
  if (
    !body.novelId ||
    !body.chapterId ||
    typeof body.paragraphIndex !== "number" ||
    body.paragraphIndex < 0 ||
    !body.image
  ) {
    return NextResponse.json({ error: "Pedido incompleto." }, { status: 400 });
  }
  const { data: novel } = await supabase
    .from("novels")
    .select("id, owner_id")
    .eq("id", body.novelId)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  const { data: chapter } = await supabase
    .from("chapters")
    .select("id, number")
    .eq("id", body.chapterId)
    .eq("novel_id", body.novelId)
    .maybeSingle();
  if (!chapter) {
    return NextResponse.json({ error: "Capítulo não encontrado nesta obra." }, { status: 404 });
  }

  const base64 = body.image.replace(/^data:image\/[a-z]+;base64,/i, "");
  if (base64.length > 12_000_000) {
    return NextResponse.json({ error: "Imagem grande demais." }, { status: 413 });
  }
  const raw = Buffer.from(base64, "base64");
  const isPng =
    raw.length > 4 && raw[0] === 0x89 && raw.toString("ascii", 1, 4) === "PNG";
  const isJpeg = raw.length > 3 && raw[0] === 0xff && raw[1] === 0xd8;
  if (raw.length < 20_000 || (!isPng && !isJpeg)) {
    return NextResponse.json({ error: "A imagem enviada não é válida." }, { status: 400 });
  }

  const { buffer: image, ext, contentType } = await compressHordeImage(raw);
  const path = `${novel.owner_id}/${novel.id}/${chapter.id}/${body.paragraphIndex}.${ext}`;
  const { error: upError } = await supabase.storage
    .from("chapter-images")
    .upload(path, image, { contentType, upsert: true });
  if (upError) return NextResponse.json({ error: upError.message }, { status: 500 });
  const { error: imgError } = await supabase.from("chapter_images").upsert(
    {
      chapter_id: chapter.id,
      paragraph_index: body.paragraphIndex,
      image_url: path,
      prompt: (body.prompt ?? "").slice(0, 1000),
      model: KAGGLE_IMAGE_MODEL,
    },
    { onConflict: "chapter_id,paragraph_index" },
  );
  if (imgError) return NextResponse.json({ error: imgError.message }, { status: 500 });

  const { count } = await supabase
    .from("chapter_images")
    .select("id", { count: "exact", head: true })
    .eq("chapter_id", chapter.id);
  return NextResponse.json({
    ok: true,
    chapterNumber: chapter.number,
    chapterImages: count ?? 0,
  });
}
