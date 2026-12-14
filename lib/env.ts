/**
 * Leitura de variáveis de ambiente.
 *
 * Variáveis públicas (NEXT_PUBLIC_*) são referenciadas de forma explícita
 * para o Next.js embutir os valores no navegador durante o build — por
 * isso o nome precisa estar exatamente em maiúsculas no painel.
 *
 * Variáveis só do servidor aceitam também a versão em minúsculas do nome,
 * para um cadastro feito pelo celular não quebrar o site inteiro.
 */

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL;

/** Variável só do servidor: nome exato ou a versão em minúsculas. */
export function serverEnv(name: string): string | undefined {
  return process.env[name] ?? process.env[name.toLowerCase()];
}
