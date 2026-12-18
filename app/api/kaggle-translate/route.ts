import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { decryptSecret } from "@/lib/server/crypto";
import { normalizeKaggleEndpoint } from "@/lib/server/kaggle-images";

/**
 * Tradução com a GPU do Kaggle do admin (dolphin3 no notebook dele).
 * Só o admin usa (pedido do Matheus em 18/12/2026). Esta rota só
 * entrega os próximos capítulos sem tradução e o endereço do texto
 * do notebook: quem traduz é o navegador do admin, direto no
 * notebook (o túnel bloqueia chamadas de servidor), e o resultado
 * volta pela rota de importação de traduções, com as mesmas travas
 * de qualidade (português, tamanho, contaminação).
 */

async function requireAdmin(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  }
  const supabase = getServiceSupabase();
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin") {
    return {
      error: NextResponse.json(
        { error: "A tradução na GPU do Kaggle é só do admin do site." },
        { status: 403 },
      ),
    };
  }
  return { user, supabase };
}

export async function GET(req: Request) {
  const auth = await requireAdmin(req);
  if ("error" in auth && auth.error) return auth.error;
  const supabase = auth.supabase!;
  const user = auth.user!;
  const url = new URL(req.url);
  const novelId = url.searchParams.get("novelId") ?? "";
  const after = Number(url.searchParams.get("after") ?? "0") || 0;
  const limit = Math.min(5, Math.max(1, Number(url.searchParams.get("limit") ?? "3") || 3));
  if (!novelId) {
    return NextResponse.json({ error: "Informe a obra." }, { status: 400 });
  }

  const { data: cred } = await supabase
    .from("api_credentials")
    .select("encrypted_key")
    .eq("provider", "kaggle-chat")
    .eq("user_id", user.id)
    .eq("consent", true)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  let endpoint: string | null = null;
  if (cred) {
    try {
      endpoint = normalizeKaggleEndpoint(decryptSecret(cred.encrypted_key as string));
    } catch {
      endpoint = null;
    }
  }
  if (!endpoint) {
    return NextResponse.json(
      {
        error:
          "Endereço do texto do Kaggle não salvo. Em Ajustes → Imagens na minha GPU (Kaggle), cole o endereço do chat (célula do túnel do texto) e salve.",
      },
      { status: 400 },
    );
  }

  const { data: novel } = await supabase
    .from("novels")
    .select("id, title, original_language")
    .eq("id", novelId)
    .maybeSingle();
  if (!novel) return NextResponse.json({ error: "Obra não encontrada." }, { status: 404 });

  const { data: chapters, error } = await supabase
    .from("chapters")
    .select("number, title, original_text")
    .eq("novel_id", novelId)
    .eq("is_translated", false)
    .gt("number", after)
    .order("number", { ascending: true })
    .limit(limit);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { count } = await supabase
    .from("chapters")
    .select("id", { count: "exact", head: true })
    .eq("novel_id", novelId)
    .eq("is_translated", false);

  return NextResponse.json({
    endpoint,
    model: "dolphin3",
    novelTitle: novel.title,
    remaining: count ?? 0,
    chapters: (chapters ?? [])
      .filter((c) => ((c.original_text as string | null) ?? "").trim().length > 0)
      .map((c) => ({
        number: c.number,
        title: c.title,
        text: c.original_text as string,
      })),
  });
}
