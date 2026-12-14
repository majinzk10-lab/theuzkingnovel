import { serverEnv, SUPABASE_ANON_KEY, SUPABASE_URL } from "../env";

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function isServiceRoleConfigured(): boolean {
  return Boolean(
    SUPABASE_URL && serverEnv("SUPABASE_SERVICE_ROLE_KEY"),
  );
}

export const CONFIG_PENDING_MESSAGE =
  "Configuração pendente: conecte o Supabase (veja docs/IMPLANTACAO.md) para o catálogo, as contas e as traduções funcionarem.";
