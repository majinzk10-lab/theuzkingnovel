import { getServerSupabase } from "./supabase/server";
import type { Chapter, ChapterImage, Novel, RankingRow, TranslationCredit } from "./types";

/**
 * Leituras públicas do catálogo. Sem Supabase configurado, retornam
 * listas vazias — a interface mostra estado vazio honesto, sem dados falsos.
 */

export async function listNovels(limit = 60): Promise<Novel[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("novels")
    .select("*")
    .eq("published", true)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as Novel[];
}

export async function getNovel(id: string): Promise<Novel | null> {
  const supabase = getServerSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("novels")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) return null;
  return (data as Novel) ?? null;
}

export async function listChapters(novelId: string): Promise<
  Pick<Chapter, "id" | "number" | "title" | "is_translated" | "published_at">[]
> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("chapters")
    .select("id, number, title, is_translated, published_at")
    .eq("novel_id", novelId)
    .order("number", { ascending: true });
  if (error) return [];
  return data ?? [];
}

export async function getChapter(
  novelId: string,
  number: number,
): Promise<{ chapter: Chapter; images: ChapterImage[] } | null> {
  const supabase = getServerSupabase();
  if (!supabase) return null;
  const { data: chapter, error } = await supabase
    .from("chapters")
    .select("*")
    .eq("novel_id", novelId)
    .eq("number", number)
    .maybeSingle();
  if (error || !chapter) return null;
  const { data: images } = await supabase
    .from("chapter_images")
    .select("*")
    .eq("chapter_id", chapter.id)
    .order("paragraph_index", { ascending: true });
  const resolved: ChapterImage[] = [];
  for (const img of (images ?? []) as ChapterImage[]) {
    if (/^https?:\/\//.test(img.image_url)) {
      resolved.push(img);
    } else {
      // Bucket privado: image_url guarda o caminho; gera URL assinada (1h).
      const { data: signed } = await supabase.storage
        .from("chapter-images")
        .createSignedUrl(img.image_url, 3600);
      if (signed?.signedUrl) resolved.push({ ...img, image_url: signed.signedUrl });
    }
  }
  return { chapter: chapter as Chapter, images: resolved };
}

export async function getRanking(limit = 10): Promise<RankingRow[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("api_donor_ranking")
    .select("*")
    .order("chapters_translated", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as RankingRow[];
}

export async function getTranslationCredits(novelId: string): Promise<TranslationCredit[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("novel_translation_credits")
    .select("*")
    .eq("novel_id", novelId)
    .order("chapters_count", { ascending: false });
  if (error) return [];
  return (data ?? []) as TranslationCredit[];
}

export interface ReleaseItem {
  chapter_id: string;
  novel_id: string;
  novel_title: string;
  chapter_number: number;
  chapter_title: string;
  is_adult: boolean;
  published_at: string;
}

/** Coluna "Traduções e lançamentos": capítulos traduzidos mais recentes. */
export async function listRecentReleases(limit = 20): Promise<ReleaseItem[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("chapters")
    .select(
      "id, novel_id, number, title, published_at, novels!inner(title, is_adult, published)",
    )
    .eq("is_translated", true)
    .eq("novels.published", true)
    .not("published_at", "is", null)
    .order("published_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((row: Record<string, unknown>) => {
    const novel = row.novels as { title: string; is_adult: boolean };
    return {
      chapter_id: row.id as string,
      novel_id: row.novel_id as string,
      novel_title: novel?.title ?? "",
      chapter_number: row.number as number,
      chapter_title: row.title as string,
      is_adult: Boolean(novel?.is_adult),
      published_at: row.published_at as string,
    };
  });
}
