import { serverEnv } from "../env";

/**
 * Acorda o tradutor do GitHub Actions na hora (segundos), em vez de esperar
 * o próximo horário agendado. Requer GITHUB_DISPATCH_TOKEN na Vercel: um
 * token fino do GitHub com permissão Actions (leitura e escrita) só neste
 * repositório. Sem o token, retorna false e vale o agendamento de 30 min.
 */
export async function wakeTranslator(): Promise<boolean> {
  const token = serverEnv("GITHUB_DISPATCH_TOKEN");
  if (!token) return false;
  const repo = serverEnv("GITHUB_REPO") ?? "majinzk10-lab/theuzkingnovel";
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/tradutor.yml/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      },
    );
    return res.status === 204;
  } catch {
    return false;
  }
}
