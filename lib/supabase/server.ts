import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv, SUPABASE_ANON_KEY, SUPABASE_URL } from "../env";
import { isServiceRoleConfigured, isSupabaseConfigured } from "./config";

/** Cliente de leitura no servidor (anon + RLS). Null se não configurado. */
export function getServerSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  return createClient(
    SUPABASE_URL!,
    SUPABASE_ANON_KEY!,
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
    SUPABASE_URL!,
    serverEnv("SUPABASE_SERVICE_ROLE_KEY")!,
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

/**
 * Leitura no servidor para catálogo/leitor: usa service role quando
 * configurada para obras +18 publicadas não darem 404 (a proteção +18
 * é o AgeGate na página). Sem service role, cai para anon + RLS.
 */
export function getReadSupabase(): SupabaseClient | null {
  if (isServiceRoleConfigured()) return getServiceSupabase();
  return getServerSupabase();
}
