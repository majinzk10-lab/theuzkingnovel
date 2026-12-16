export interface Novel {
  id: string;
  owner_id: string;
  title: string;
  author: string | null;
  synopsis: string | null;
  cover_url: string | null;
  genres: string[];
  original_language: string | null;
  status: string;
  is_adult: boolean;
  published: boolean;
  translation_status?: string;
  created_at: string;
  updated_at: string;
  views_count?: number;
}

export interface Chapter {
  id: string;
  novel_id: string;
  number: number;
  title: string;
  original_text: string | null;
  translated_text: string | null;
  is_translated: boolean;
  translated_by: string | null;
  published_at: string | null;
  created_at: string;
}

export interface ChapterImage {
  id: string;
  chapter_id: string;
  paragraph_index: number;
  image_url: string;
  prompt: string | null;
  model: string | null;
}

export interface RankingRow {
  user_id: string;
  username: string;
  chapters_translated: number;
  chars_translated: number;
  novels_count: number;
  donations_count: number;
  nvidia_chapters?: number;
  nvidia_chars?: number;
  gemini_chapters?: number;
  gemini_chars?: number;
}

export interface TranslationCredit {
  novel_id: string;
  user_id: string;
  username: string;
  chapters_count: number;
  chars_count: number;
  provider?: string;
}

export const GENRES = [
  "Novel", "Mangá", "Manhwa", "Manhua",
  "Ação", "Aventura", "Comédia", "Drama", "Fantasia", "Ficção científica",
  "Horror", "Mistério", "Romance", "Slice of Life", "Sobrenatural",
  "Wuxia", "Xianxia", "Xuanhuan", "Reencarnação", "Sistema", "Cultivo",
  "+18",
] as const;
