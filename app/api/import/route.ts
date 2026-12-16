import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/**
 * Importação de obra já parseada no navegador (EPUB de texto).
 * Declaração de direitos é obrigatória: só obras próprias, licenciadas,
 * autorizadas ou em domínio público.
 */
interface ImportChapter {
  number: number;
  title: string;
  text: string;
  images?: string[];
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    author?: string;
    synopsis?: string;
    genres?: string[];
    originalLanguage?: string;
    isAdult?: boolean;
    rightsType?: string;
    rightsDeclaration?: string;
    sourceFormat?: string;
    chapters?: ImportChapter[];
    coverDataUrl?: string;
    aiCover?: boolean;
  };

  if (!body.title?.trim()) {
    return NextResponse.json({ error: "Título é obrigatório." }, { status: 400 });
  }
  const allowedRights = ["own", "licensed", "authorized", "public_domain"];
  if (!body.rightsType || !allowedRights.includes(body.rightsType)) {
    return NextResponse.json(
      { error: "Informe o tipo de direito: obra própria, licenciada, autorizada ou domínio público." },
      { status: 400 },
    );
  }
  if (!body.rightsDeclaration?.trim()) {
    return NextResponse.json(
      { error: "A declaração de direitos é obrigatória." },
      { status: 400 },
    );
  }
  const chapters = (body.chapters ?? []).filter(
    (c) =>
      (c.text && c.text.trim().length > 0) ||
      (c.images && c.images.length > 0),
  );
  if (chapters.length === 0) {
    return NextResponse.json(
      { error: "Nenhum capítulo com texto ou páginas." },
      { status: 400 },
    );
  }
  if (chapters.length > 3000) {
    return NextResponse.json({ error: "Máximo de 3000 capítulos por importação." }, { status: 400 });
  }

  const supabase = getServiceSupabase();

  // Obra igual já adicionada? Compara o título normalizado (sem acento,
  // pontuação ou maiúsculas) com o catálogo inteiro.
  const normalize = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdminUser = profile?.role === "admin";
  const { data: existing } = await supabase
    .from("novels")
    .select("id, title, published, owner_id, review_status");
  const normalizedTitle = normalize(body.title!.trim());
  const duplicate = normalizedTitle
    ? (existing ?? []).find(
        (n) =>
          normalize(n.title as string) === normalizedTitle &&
          (n.published || n.owner_id === user.id),
      )
    : undefined;
  if (duplicate && !duplicate.published) {
    // Obra sua ainda não publicada: entra no ar na hora; a tradução
    // automática aguarda aprovação do admin (admin já nasce aprovada).
    await supabase
      .from("novels")
      .update({
        published: true,
        review_status: "approved",
        translation_status: isAdminUser ? "approved" : "pending",
      })
      .eq("id", duplicate.id);
    return NextResponse.json({
      novelId: duplicate.id,
      chapters: chapters.length,
      pendingTranslation: !isAdminUser,
    });
  }
  if (duplicate) {
    return NextResponse.json(
      {
        error: `Esta obra já está adicionada: “${duplicate.title}”.`,
        existingNovelId: duplicate.id,
      },
      { status: 409 },
    );
  }

  const { data: novel, error: novelError } = await supabase
    .from("novels")
    .insert({
      owner_id: user.id,
      title: body.title.trim(),
      author: body.author?.trim() || null,
      synopsis: body.synopsis?.trim() || null,
      genres: body.genres ?? [],
      original_language: body.originalLanguage || "en",
      status: "ongoing",
      is_adult: Boolean(body.isAdult),
      rights_type: body.rightsType,
      rights_declaration: body.rightsDeclaration.trim(),
      source_format: body.sourceFormat ?? "manual",
      // A obra entra no ar na hora para todo mundo; a tradução
      // automática é que aguarda aprovação do admin.
      published: true,
      review_status: "approved",
      translation_status: isAdminUser ? "approved" : "pending",
    })
    .select("id")
    .single();
  if (novelError || !novel) {
    return NextResponse.json(
      { error: novelError?.message ?? "Falha ao criar a obra." },
      { status: 500 },
    );
  }

  const rows = chapters.map((c, i) => ({
    novel_id: novel.id,
    number: i + 1,
    title: c.title || `Capítulo ${i + 1}`,
    original_text: c.text || "",
    is_translated: false,
    char_count: (c.text || "").length,
    // Publicado na hora: sem published_at o capítulo fica invisível
    // para quem não é dono/admin (regra can_read_chapter no banco).
    published_at: new Date().toISOString(),
  }));
  // Insere em lotes para obras grandes.
  const insertedIds: string[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const { data: inserted, error } = await supabase
      .from("chapters")
      .insert(rows.slice(i, i + 200))
      .select("id, number");
    for (const row of inserted ?? []) insertedIds[row.number - 1] = row.id;
    if (error) {
      // Sem capítulos não fica obra fantasma (que daria 404 depois).
      await supabase.from("novels").delete().eq("id", novel.id);
      return NextResponse.json(
        { error: `Capítulos falharam e a obra não foi publicada: ${error.message}` },
        { status: 500 },
      );
    }
  }

  // Páginas de mangá/manhwa/manhua: sobe as imagens e liga ao capítulo.
  for (let i = 0; i < chapters.length; i++) {
    const images = chapters[i].images ?? [];
    const chapterId = insertedIds[i];
    if (!chapterId || images.length === 0) continue;
    const imageRows = [];
    for (let j = 0; j < images.length; j++) {
      if (images[j].startsWith("uploads/")) {
        imageRows.push({
          chapter_id: chapterId,
          image_url: images[j],
          paragraph_index: j,
          prompt: "Página do arquivo",
        });
        continue;
      }
      const match = images[j].match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      if (!match) continue;
      const ext = match[1].split("/")[1].replace("jpeg", "jpg");
      const path = `${novel.id}/${chapterId}/${j}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("chapter-images")
        .upload(path, Buffer.from(match[2], "base64"), {
          contentType: match[1],
          upsert: true,
        });
      if (!uploadError) {
        imageRows.push({
          chapter_id: chapterId,
          image_url: path,
          paragraph_index: j,
          prompt: "Página do EPUB",
        });
      }
    }
    if (imageRows.length > 0) {
      await supabase.from("chapter_images").insert(imageRows);
      await supabase
        .from("chapters")
        .update({ is_translated: true })
        .eq("id", chapterId);
    }
  }

  // Capa: do arquivo ou manual (data URL) sobe para o bucket público.
  if (body.coverDataUrl) {
    const match = body.coverDataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (match) {
      const ext = match[1].split("/")[1].replace("jpeg", "jpg");
      const path = `${novel.id}/cover.${ext}`;
      const { error: coverError } = await supabase.storage
        .from("covers")
        .upload(path, Buffer.from(match[2], "base64"), {
          contentType: match[1],
          upsert: true,
        });
      if (!coverError) {
        const { data: pub } = supabase.storage.from("covers").getPublicUrl(path);
        await supabase
          .from("novels")
          .update({ cover_url: pub.publicUrl })
          .eq("id", novel.id);
      }
    }
  } else if (body.aiCover) {
    try {
      const { generateCoverIfMissing } = await import("@/lib/server/pipeline");
      await generateCoverIfMissing(user.id, novel.id, "nvidia");
    } catch {
      // Sem chave NVIDIA a obra fica sem capa; não falha a importação.
    }
  }

  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "novel_imported",
    entity_type: "novel",
    entity_id: novel.id,
    metadata: { chapters: rows.length, rights_type: body.rightsType },
  });

  return NextResponse.json({ novelId: novel.id, chapters: rows.length , pendingTranslation: !isAdminUser });
}
