/** Provedores de IA que o usuário pode cadastrar com a própria chave. */
export type Provider = "nvidia" | "gemini" | "aihorde";

// NVIDIA: capas + escolha de cenas. AI Horde: imagens anime das
// cenas (a chave gratuita melhora a prioridade na fila).
export const PROVIDERS: Provider[] = ["nvidia", "aihorde"];

export const PROVIDER_LABEL: Record<Provider, string> = {
  nvidia: "NVIDIA",
  gemini: "Gemini",
  aihorde: "AI Horde",
};

export function isProvider(value: unknown): value is Provider {
  return value === "nvidia" || value === "gemini" || value === "aihorde";
}
