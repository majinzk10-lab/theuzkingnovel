/** XP de leitura: cada capítulo lido vale 10 XP. */
export const XP_PER_CHAPTER = 10;

export function xpForChapters(chaptersRead: number): number {
  return chaptersRead * XP_PER_CHAPTER;
}

/** Nível: sobe cada vez mais devagar (50, 200, 450, 800… XP). */
export function levelForXp(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1;
}

export function xpForLevel(level: number): number {
  return 50 * (level - 1) * (level - 1);
}

export function levelTitle(level: number): string {
  if (level >= 20) return "Lenda da Leitura";
  if (level >= 15) return "Mestre dos Capítulos";
  if (level >= 10) return "Devorador de Novels";
  if (level >= 7) return "Leitor Veterano";
  if (level >= 4) return "Leitor Dedicado";
  if (level >= 2) return "Leitor em Ascensão";
  return "Leitor Iniciante";
}

export function levelProgress(xp: number): { level: number; pct: number; next: number } {
  const level = levelForXp(xp);
  const current = xpForLevel(level);
  const next = xpForLevel(level + 1);
  const pct = next > current ? Math.min(100, Math.round(((xp - current) / (next - current)) * 100)) : 100;
  return { level, pct, next };
}
