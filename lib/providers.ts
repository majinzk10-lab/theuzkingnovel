/** Provedores de IA que o usuário pode cadastrar com a própria chave. */
export type Provider = "nvidia" | "gemini";

export const PROVIDERS: Provider[] = ["nvidia"]; // só NVIDIA + FLUX (decisão do dono)

export const PROVIDER_LABEL: Record<Provider, string> = {
  nvidia: "NVIDIA",
  gemini: "Gemini",
};

export function isProvider(value: unknown): value is Provider {
  return value === "nvidia" || value === "gemini";
}
