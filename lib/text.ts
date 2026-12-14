/** Remove parágrafos idênticos consecutivos (duplicação de EPUB/modelo). */
export function dedupeConsecutiveParagraphs(text: string): string {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of paragraphs) {
    const normalized = p.toLowerCase().replace(/\s+/g, " ");
    const prev = out[out.length - 1]?.toLowerCase().replace(/\s+/g, " ");
    if (normalized !== prev) out.push(p);
  }
  return out.join("\n\n");
}
