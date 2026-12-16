import { getServiceSupabase } from "../supabase/server";

/** Papel do usuário no perfil ('reader', 'contributor', 'supporter', 'admin'). */
export async function getProfileRole(userId: string): Promise<string> {
  const supabase = getServiceSupabase();
  const { data } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .maybeSingle();
  return (data?.role as string) ?? "reader";
}

export async function isAdmin(userId: string): Promise<boolean> {
  return (await getProfileRole(userId)) === "admin";
}
