import { getReadSupabase as getServerSupabase } from "./supabase/server";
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
  // Paginação: obras com mais de 1000 capítulos esbarrariam no limite
  // padrão de linhas do PostgREST e a lista viria cortada.
  const all: Pick<
    Chapter,
    "id" | "number" | "title" | "is_translated" | "published_at"
  >[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("chapters")
      .select("id, number, title, is_translated, published_at")
      .eq("novel_id", novelId)
      .order("number", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) return all;
    all.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return all;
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

export interface NovelStats {
  chapters_count: number;
  translated_count: number;
  rating_avg: number | null;
  rating_count: number;
}

/**
 * Métricas reais dos cards: capítulos e avaliação média.
 * (Leituras não existem no banco ainda — sem inventar número.)
 */
export async function getNovelStats(
  novelIds: string[],
): Promise<Map<string, NovelStats>> {
  const stats = new Map<string, NovelStats>();
  for (const id of novelIds) {
    stats.set(id, {
      chapters_count: 0,
      translated_count: 0,
      rating_avg: null,
      rating_count: 0,
    });
  }
  const supabase = getServerSupabase();
  if (!supabase || novelIds.length === 0) return stats;
  // Contagens exatas por obra: uma consulta única com .in() esbarra no
  // limite de 1000 linhas do PostgREST e truncava os números dos cards
  // (obras grandes apareciam com 0 ou contagem parcial na home).
  await Promise.all(
    novelIds.map(async (id) => {
      const entry = stats.get(id);
      if (!entry) return;
      const [chaptersRes, translatedRes, ratingsRes] = await Promise.all([
        supabase
          .from("chapters")
          .select("id", { count: "exact", head: true })
          .eq("novel_id", id),
        supabase
          .from("chapters")
          .select("id", { count: "exact", head: true })
          .eq("novel_id", id)
          .eq("is_translated", true),
        supabase.from("ratings").select("score").eq("novel_id", id),
      ]);
      entry.chapters_count = chaptersRes.count ?? 0;
      entry.translated_count = translatedRes.count ?? 0;
      const scores = (ratingsRes.data ?? []).map((r) => r.score as number);
      entry.rating_count = scores.length;
      if (scores.length > 0) {
        entry.rating_avg = scores.reduce((a, b) => a + b, 0) / scores.length;
      }
    }),
  );
  return stats;
}

export interface ReleaseItem {
  key: string;
  kind: "translation" | "new_novel" | "new_chapter";
  novel_id: string;
  novel_title: string;
  chapter_number: number | null;
  chapter_title: string | null;
  is_adult: boolean;
  at: string;
}

/**
 * Coluna "Traduções e lançamentos": mistura traduções recentes, obras
 * novas e capítulos novos, do mais recente para o mais antigo.
 */
export async function listRecentReleases(limit = 8): Promise<ReleaseItem[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const [{ data: chapters }, { data: novels }] = await Promise.all([
    supabase
      .from("chapters")
      .select(
        "id, novel_id, number, title, is_translated, published_at, novels!inner(title, is_adult, published)",
      )
      .eq("novels.published", true)
      .not("published_at", "is", null)
      .order("published_at", { ascending: false })
      .limit(limit * 2),
    supabase
      .from("novels")
      .select("id, title, is_adult, created_at")
      .eq("published", true)
      .order("created_at", { ascending: false })
      .limit(limit),
  ]);
  const items: ReleaseItem[] = [];
  for (const row of (chapters ?? []) as Record<string, unknown>[]) {
    const novel = row.novels as { title: string; is_adult: boolean };
    items.push({
      key: `chapter-${row.id as string}`,
      kind: row.is_translated ? "translation" : "new_chapter",
      novel_id: row.novel_id as string,
      novel_title: novel?.title ?? "",
      chapter_number: row.number as number,
      chapter_title: row.title as string,
      is_adult: Boolean(novel?.is_adult),
      at: row.published_at as string,
    });
  }
  for (const row of novels ?? []) {
    items.push({
      key: `novel-${row.id as string}`,
      kind: "new_novel",
      novel_id: row.id as string,
      novel_title: row.title as string,
      chapter_number: null,
      chapter_title: null,
      is_adult: Boolean(row.is_adult),
      at: row.created_at as string,
    });
  }
  items.sort((a, b) => b.at.localeCompare(a.at));
  // Uma obra recém-adicionada gera dezenas de capítulos no mesmo instante;
  // mantém no máximo 3 itens por obra para a coluna não virar uma obra só.
  const perNovel = new Map<string, number>();
  const result: ReleaseItem[] = [];
  for (const item of items) {
    const count = perNovel.get(item.novel_id) ?? 0;
    if (count >= 3) continue;
    perNovel.set(item.novel_id, count + 1);
    result.push(item);
    if (result.length >= limit) break;
  }
  return result;
}
