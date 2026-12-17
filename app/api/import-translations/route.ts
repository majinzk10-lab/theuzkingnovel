import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { findModelContamination, maxTranslationRatio } from "@/lib/server/translation-core";
import { checkParagraphs } from "@/lib/language";
import { isAdmin } from "@/lib/server/admin";

export const maxDuration = 300;

/**
 * Importa traduções prontas (ex.: traduzidas pelo Muse) para uma obra
 * do próprio usuário. Formato do arquivo (JSON):
 * {
 *   "novelId": "...",
 *   "chapters": [
 *     { "number": 12, "text": "texto traduzido...", "retranslate": false,
 *       "images": [{ "paragraphIndex": 40, "base64": "..." }] }
 *   ]
 * }
 * Cada capítulo passa pelas mesmas travas das máquinas: português
 * válido, sem conversa de IA, tamanho compatível com o original.
 * Capítulo já traduzido só é substituído com "retranslate": true.
 */
interface ImportChapter {
  number: number;
  text?: string;
  title?: string;
  retranslate?: boolean;
  /** Remove a tradução do capítulo (volta ao original, sem tradução). */
  clearTranslation?: boolean;
  images?: { paragraphIndex: number; base64: string }[];
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => null)) as {
    novelId?: string;
    chapters?: ImportChapter[];
    novel?: {
      synopsis?: string;
      genres?: string[];
      coverBase64?: string;
      title?: string;
      author?: string;
      originalLanguage?: string;
      status?: string;
    };
  } | null;
  const hasNovelUpdate = Boolean(
    body?.novel &&
      (body.novel.synopsis ||
        body.novel.genres?.length ||
        body.novel.coverBase64 ||
        body.novel.title ||
        body.novel.author !== undefined ||
        body.novel.originalLanguage ||
        body.novel.status),
  );
  if (!body?.novelId || (!Array.isArray(body.chapters) && !hasNovelUpdate) || ((body.chapters?.length ?? 0) === 0 && !hasNovelUpdate)) {
    return NextResponse.json(
      { error: "Arquivo inválido: esperava { novelId, chapters: [...] }." },
      { status: 400 },
    );
  }
  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("id, owner_id, title, translation_status, admin_locked, original_language")
    .eq("id", body.novelId)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  const userIsAdmin = await isAdmin(user.id);
  if (novel.owner_id !== user.id && !userIsAdmin) {
    return NextResponse.json(
      { error: "Só o dono da obra pode importar traduções para ela." },
      { status: 403 },
    );
  }
  // Obra travada pelo admin: só ele altera capa, sinopse, tags e traduções.
  if (novel.admin_locked && !userIsAdmin) {
    return NextResponse.json(
      { error: "Esta obra foi arrumada pelo admin e está travada: só ele pode alterar capa, sinopse, tags e traduções." },
      { status: 403 },
    );
  }

  // Arrumação da obra (opcional): sinopse, tags e capa novas.
  let novelUpdated = false;
  if (hasNovelUpdate && body.novel) {
    const update: Record<string, unknown> = {};
    if (body.novel.title?.trim()) update.title = body.novel.title.trim();
    if (body.novel.author !== undefined) update.author = body.novel.author.trim() || null;
    if (body.novel.originalLanguage?.trim()) {
      update.original_language = body.novel.originalLanguage.trim();
    }
    if (body.novel.status && ["ongoing", "completed", "hiatus"].includes(body.novel.status)) {
      update.status = body.novel.status;
    }
    if (body.novel.synopsis?.trim()) update.synopsis = body.novel.synopsis.trim();
    if (body.novel.genres?.length) {
      update.genres = body.novel.genres
        .map((g) => String(g).trim())
        .filter(Boolean)
        .slice(0, 10);
    }
    if (body.novel.coverBase64) {
      const buf = Buffer.from(body.novel.coverBase64, "base64");
      if (buf.length < 20_000) {
        return NextResponse.json({ error: "Capa inválida (arquivo muito pequeno)." }, { status: 400 });
      }
      const path = `${novel.owner_id}/${novel.id}.jpg`;
      const { error: upError } = await supabase.storage
        .from("covers")
        .upload(path, buf, { contentType: "image/jpeg", upsert: true });
      if (upError) return NextResponse.json({ error: upError.message }, { status: 500 });
      const { data: pub } = supabase.storage.from("covers").getPublicUrl(path);
      update.cover_url = `${pub.publicUrl}?v=${Date.now()}`;
    }
    // Obra que o admin arruma fica travada: só ele altera depois.
    if (userIsAdmin && Object.keys(update).length > 0) update.admin_locked = true;
    if (Object.keys(update).length > 0) {
      const { error: updError } = await supabase.from("novels").update(update).eq("id", novel.id);
      if (updError) return NextResponse.json({ error: updError.message }, { status: 500 });
      novelUpdated = true;
    }
  }
  // Importar tradução pronta também é traduzir: precisa da aprovação
  // do admin (o próprio admin sempre pode).
  if ((body.chapters?.length ?? 0) > 0 && novel.translation_status !== "approved" && !userIsAdmin) {
    return NextResponse.json(
      {
        error:
          "A tradução desta obra aguarda aprovação do admin. Enquanto isso, a leitura é com o tradutor do navegador.",
      },
      { status: 403 },
    );
  }

  const results: { number: number; status: string; detail?: string }[] = [];
  for (const item of body.chapters ?? []) {
    const number = Number(item.number);
    try {
      const { data: chapter } = await supabase
        .from("chapters")
        .select("id, number, original_text, translated_text, is_translated")
        .eq("novel_id", novel.id)
        .eq("number", number)
        .maybeSingle();
      if (!chapter) {
        results.push({ number, status: "erro", detail: "capítulo não existe" });
        continue;
      }
      const text = (item.text ?? "").trim();
      if (item.clearTranslation) {
        const { error } = await supabase
          .from("chapters")
          .update({
            ...(item.title?.trim() ? { title: item.title.trim() } : {}),
            translated_text: null,
            is_translated: false,
            language_status: "original",
            translated_by: null,
            translated_with: null,
            published_at: null,
          })
          .eq("id", chapter.id);
        if (error) throw new Error(error.message);
        results.push({ number, status: "tradução removida" });
        continue;
      }
      if (!text && item.title?.trim() && !(item.images?.length)) {
        // Só renomear o capítulo (ex.: capítulos de imagem com nome de arquivo).
        const { error } = await supabase
          .from("chapters")
          .update({ title: item.title.trim() })
          .eq("id", chapter.id);
        if (error) throw new Error(error.message);
        results.push({ number, status: "título atualizado" });
        continue;
      }
      if (text) {
        if (chapter.is_translated && chapter.translated_text && !item.retranslate) {
          results.push({ number, status: "ignorado", detail: "já traduzido" });
        } else {
          const original = ((chapter.original_text as string | null) ?? "").trim();
          const contamination = findModelContamination(text);
          if (contamination) {
            results.push({
              number,
              status: "recusado",
              detail: `conversa de IA detectada ("${contamination}")`,
            });
            continue;
          }
          if (
            original &&
            (text.length < original.length * 0.35 ||
              text.length > original.length * maxTranslationRatio(novel.original_language))
          ) {
            results.push({ number, status: "recusado", detail: "tamanho incompatível com o original" });
            continue;
          }
          const checks = checkParagraphs(text);
          const ptRatio = checks.length
            ? checks.filter((c) => c.ok).length / checks.length
            : 0;
          if (ptRatio < 0.8) {
            results.push({
              number,
              status: "recusado",
              detail: `só ${Math.round(ptRatio * 100)}% dos parágrafos em português`,
            });
            continue;
          }
          const { error } = await supabase
            .from("chapters")
            .update({
              ...(item.title?.trim() ? { title: item.title.trim() } : {}),
              translated_text: text,
              is_translated: true,
              language_status: "published",
              translated_by: user.id,
              translated_with: "Muse (importado)",
              published_at: new Date().toISOString(),
            })
            .eq("id", chapter.id);
          if (error) throw new Error(error.message);
          results.push({ number, status: item.retranslate ? "retraduzido" : "publicado" });
        }
      }
      // Imagens das cenas (opcional): sobem para o bucket privado e
      // aparecem no meio do capítulo, no parágrafo indicado. Importar
      // imagens substitui as antigas do capítulo (limpa, por exemplo,
      // imagens pretas de gerações anteriores).
      const validImages = (item.images ?? []).filter(
        (image) => Buffer.from(image.base64, "base64").length >= 20_000,
      );
      if (validImages.length > 0) {
        await supabase.from("chapter_images").delete().eq("chapter_id", chapter.id);
      }
      for (const image of validImages) {
        const buf = Buffer.from(image.base64, "base64");
        const path = `${user.id}/${novel.id}/${chapter.id}/${image.paragraphIndex}.jpg`;
        const { error: upError } = await supabase.storage
          .from("chapter-images")
          .upload(path, buf, { contentType: "image/jpeg", upsert: true });
        if (upError) throw new Error(upError.message);
        await supabase.from("chapter_images").upsert(
          {
            chapter_id: chapter.id,
            paragraph_index: image.paragraphIndex,
            image_url: path,
            model: "Muse (importado)",
          },
          { onConflict: "chapter_id,paragraph_index" },
        );
      }
      if (!text && (item.images?.length ?? 0) > 0) {
        results.push({ number, status: "imagens" });
      }
    } catch (err) {
      results.push({
        number,
        status: "erro",
        detail: err instanceof Error ? err.message : "erro desconhecido",
      });
    }
  }

  const published = results.filter((r) => ["publicado", "retraduzido"].includes(r.status)).length;
  return NextResponse.json({ published, novelUpdated, results });
}
