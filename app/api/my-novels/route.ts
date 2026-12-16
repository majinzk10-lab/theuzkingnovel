import { NextResponse } from "next/server";
import { getServiceSupabase, getUserFromRequest } from "@/lib/supabase/server";
import { getProfileRole } from "@/lib/server/admin";

/** Obras do próprio usuário (com status de revisão) e se ele é admin. */
export async function GET(req: Request) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });
  const supabase = getServiceSupabase();
  const [{ data: novels }, role, { count: pendingCount }] = await Promise.all([
    supabase
      .from("novels")
      .select("id, title, published, review_status, created_at")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: false }),
    getProfileRole(user.id),
    supabase
      .from("novels")
      .select("id", { count: "exact", head: true })
      .eq("review_status", "pending"),
  ]);
  return NextResponse.json({
    novels: novels ?? [],
    isAdmin: role === "admin",
    pendingCount: role === "admin" ? (pendingCount ?? 0) : 0,
  });
}
