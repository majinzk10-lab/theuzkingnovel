import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/server/crypto";
import * as nvidia from "@/lib/server/nvidia";
import { characterNameKey } from "@/lib/server/translation-core";

/**
 * Pré-leitura da obra (pedido do dono em 18/12/2026): lê os
 * capítulos em ordem e monta as fichas de aparência dos
 * personagens importantes ANTES de gerar imagens — inclusive com
 * descrições que só aparecem capítulos depois — para a aparência
 * final valer desde o capítulo 1.
 *
 * O cliente chama em lotes: { novelId, fromChapter } devolve
 * { scannedTo, total, done, charactersFound }. As fichas são
 * gravadas em novel_characters a cada lote (aparência mais
 * completa substitui a mais curta; ficha já rica não muda).
 */

const BATCH = 6;

export async function POST(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    novelId?: string;
    fromChapter?: number;
  };
  if (!body.novelId) return NextResponse.json({ error: "Obra não informada." }, { status: 400 });

  const supabase = getServiceSupabase();
  const { data: novel } = await supabase
    .from("novels")
    .select("*")
    .eq("id", body.novelId)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const isAdmin = profile?.role === "admin";
  if (!isAdmin && novel.owner_id !== user.id) {
    return NextResponse.json(
      { error: "Só o dono da obra ou o admin podem pré-ler os personagens." },
      { status: 403 },
    );
  }
  if (!isAdmin && novel.admin_locked) {
    return NextResponse.json(
      { error: "Esta obra foi arrumada pelo admin e está travada." },
      { status: 403 },
    );
  }

  const fromChapter = Math.max(1, Math.trunc(body.fromChapter ?? 1));
  const { data: chapters } = await supabase
    .from("chapters")
    .select("id, number, original_text, translated_text, is_translated")
    .eq("novel_id", body.novelId)
    .gte("number", fromChapter)
    .order("number", { ascending: true })
    .limit(BATCH);
  const { count: total } = await supabase
    .from("chapters")
    .select("id", { count: "exact", head: true })
    .eq("novel_id", body.novelId);

  if (!chapters || chapters.length === 0) {
    return NextResponse.json({ scannedTo: fromChapter - 1, total: total ?? 0, done: true, charactersFound: 0 });
  }

  const { data: credentials } = await supabase
    .from("api_credentials")
    .select("*")
    .eq("provider", "nvidia")
    .eq("consent", true)
    .is("revoked_at", null)
    .order("last_used_at", { ascending: true, nullsFirst: true });
  const candidates = [
    ...(credentials ?? []).filter((c) => c.user_id === user.id),
    ...(credentials ?? []).filter((c) => c.user_id !== user.id),
  ];
  if (candidates.length === 0) {
    return NextResponse.json(
      { error: "Nenhuma chave NVIDIA disponível para a pré-leitura." },
      { status: 503 },
    );
  }

  const { data: knownRows } = await supabase
    .from("novel_characters")
    .select("name, appearance")
    .eq("novel_id", body.novelId);
  const known = new Map<string, { name: string; appearance: string }>();
  for (const row of knownRows ?? []) {
    known.set(characterNameKey(row.name as string), {
      name: row.name as string,
      appearance: row.appearance as string,
    });
  }

  let charactersFound = 0;
  let scannedTo = fromChapter - 1;
  for (const chapter of chapters) {
    const text = (
      chapter.is_translated && chapter.translated_text
        ? (chapter.translated_text as string)
        : (chapter.original_text as string) || ""
    ).trim();
    scannedTo = chapter.number as number;
    if (!text) continue;
    let sheets: { name: string; appearance: string }[] = [];
    let lastError: unknown = null;
    for (const cred of candidates) {
      try {
        const apiKey = decryptSecret(cred.encrypted_key as string);
        sheets = await nvidia.extractCharacterSheets(apiKey, text, [...known.values()]);
        lastError = null;
        break;
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) continue; // capítulo pulado nesta pré-leitura; a geração ainda aprende no caminho
    for (const sheet of sheets) {
      const key = characterNameKey(sheet.name);
      const current = known.get(key);
      // Ficha nova entra; ficha existente só troca se a nova for
      // bem mais completa (descrição posterior mais rica).
      if (!current || sheet.appearance.length > current.appearance.length + 20) {
        known.set(key, sheet);
        charactersFound++;
        await supabase.from("novel_characters").upsert(
          {
            novel_id: body.novelId,
            name: sheet.name,
            name_key: key,
            appearance: sheet.appearance,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "novel_id,name_key" },
        );
      }
    }
  }

  const lastNumber = chapters[chapters.length - 1].number as number;
  return NextResponse.json({
    scannedTo,
    total: total ?? 0,
    done: chapters.length < BATCH || lastNumber >= (total ?? 0),
    charactersFound,
    charactersTotal: known.size,
  });
}
