import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";

/**
 * Remove obras duplicadas (mesmo nome) do catálogo.
 * Admin limpa o catálogo inteiro; usuário comum limpa só as próprias.
 * De cada grupo com o mesmo título normalizado, fica a melhor cópia:
 * mais capítulos traduzidos, depois mais capítulos, depois a mais antiga.
 * As outras são apagadas com capítulos, fila e comentários (cascade).
 */
function normalize(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const supabase = getServiceSupabase();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdmin = profile?.role === "admin";

  let query = supabase
    .from("novels")
    .select("id, title, owner_id, created_at")
    .order("created_at", { ascending: true });
  if (!isAdmin) query = query.eq("owner_id", user.id);
  const { data: novels, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const groups = new Map<string, typeof novels>();
  for (const novel of novels ?? []) {
    const key = normalize(novel.title as string);
    const group = groups.get(key) ?? [];
    group.push(novel);
    groups.set(key, group);
  }

  const duplicateGroups = [...groups.values()].filter((g) => g.length > 1);
  if (duplicateGroups.length === 0) {
    return NextResponse.json({ removed: 0, kept: [] });
  }

  // Qualidade de cada cópia: capítulos traduzidos e total de capítulos.
  const ids = duplicateGroups.flat().map((n) => n.id as string);
  const { data: chapters } = await supabase
    .from("chapters")
    .select("novel_id, is_translated")
    .in("novel_id", ids);
  const score = new Map<string, { translated: number; total: number }>();
  for (const chapter of chapters ?? []) {
    const entry = score.get(chapter.novel_id as string) ?? { translated: 0, total: 0 };
    entry.total++;
    if (chapter.is_translated) entry.translated++;
    score.set(chapter.novel_id as string, entry);
  }

  const removedTitles: string[] = [];
  const keptTitles: string[] = [];
  for (const group of duplicateGroups) {
    const sorted = [...group].sort((a, b) => {
      const sa = score.get(a.id as string) ?? { translated: 0, total: 0 };
      const sb = score.get(b.id as string) ?? { translated: 0, total: 0 };
      if (sb.translated !== sa.translated) return sb.translated - sa.translated;
      if (sb.total !== sa.total) return sb.total - sa.total;
      return String(a.created_at).localeCompare(String(b.created_at));
    });
    const [keep, ...remove] = sorted;
    keptTitles.push(keep.title as string);
    for (const novel of remove) {
      const { error: deleteError } = await supabase
        .from("novels")
        .delete()
        .eq("id", novel.id);
      if (deleteError) {
        return NextResponse.json(
          { error: `Falha ao remover “${novel.title}”: ${deleteError.message}` },
          { status: 500 },
        );
      }
      removedTitles.push(novel.title as string);
    }
  }

  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "novels_deduped",
    entity_type: "novel",
    metadata: { removed: removedTitles, kept: keptTitles },
  });

  return NextResponse.json({ removed: removedTitles.length, kept: keptTitles });
}
