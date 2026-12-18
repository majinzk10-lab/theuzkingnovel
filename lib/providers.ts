/** Provedores de IA que o usuário pode cadastrar com a própria chave. */
export type Provider = "nvidia" | "gemini" | "aihorde" | "kaggle";

// NVIDIA: capas + escolha de cenas. AI Horde: imagens anime das
// cenas (a chave gratuita melhora a prioridade na fila). Kaggle:
// endereço do notebook do admin (GPU dele) — fora da lista pública
// abaixo porque só o admin cadastra, pela rota própria dele.
export const PROVIDERS: Provider[] = ["nvidia", "aihorde"];

export const PROVIDER_LABEL: Record<Provider, string> = {
  nvidia: "NVIDIA",
  gemini: "Gemini",
  aihorde: "AI Horde",
  kaggle: "Kaggle (minha GPU)",
};

/** Provedores da rota genérica de chaves (Kaggle tem rota própria, só admin). */
export function isProvider(value: unknown): value is Provider {
  return value === "nvidia" || value === "gemini" || value === "aihorde";
}
