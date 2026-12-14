import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isServiceRoleConfigured, isSupabaseConfigured } from "./config";

/** Cliente de leitura no servidor (anon + RLS). Null se não configurado. */
export function getServerSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false } },
  );
}

/**
 * Cliente administrativo (service role) — SOMENTE servidor/worker.
 * Ignora RLS: use apenas em rotas autenticadas e no worker de tradução.
 */
export function getServiceSupabase(): SupabaseClient {
  if (!isServiceRoleConfigured()) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor (veja docs/IMPLANTACAO.md).",
    );
  }
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

/** Valida o Bearer token do usuário e devolve o usuário, ou null. */
export async function getUserFromRequest(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token || !isSupabaseConfigured()) return null;
  const supabase = getServerSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}
