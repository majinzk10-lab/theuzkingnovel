import { serverEnv } from "../env";

/**
 * Acorda o tradutor do GitHub Actions na hora (segundos), em vez de esperar
 * o próximo horário agendado. Requer GITHUB_DISPATCH_TOKEN na Vercel: um
 * token fino do GitHub com permissão Actions (leitura e escrita) só neste
 * repositório. Sem o token, não acorda e vale o agendamento de 30 min.
 *
 * Devolve o motivo quando não acorda (sem vazar o token) para a rota
 * mostrar no JSON e o log do servidor registrar — foi assim que o
 * "tradutor não acordou" ficou invisível: tudo falhava em silêncio.
 */
export interface WakeResult {
  woken: boolean;
  reason?: string;
}

export async function wakeTranslatorDetailed(): Promise<WakeResult> {
  const token = serverEnv("GITHUB_DISPATCH_TOKEN")?.trim();
  if (!token) {
    const reason =
      "GITHUB_DISPATCH_TOKEN não está no ambiente do servidor " +
      "(cadastre na Vercel e republica para valer).";
    console.warn(`[dispatch] tradutor não acordado: ${reason}`);
    return { woken: false, reason };
  }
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
        signal: AbortSignal.timeout(8000),
      },
    );
    if (res.status === 204) return { woken: true };
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    const hint =
      res.status === 401 || res.status === 403
        ? "token inválido, expirado ou sem permissão Actions (Read and write) neste repositório"
        : res.status === 404
          ? "repositório/workflow não encontrado para este token (acesso só ao repositório theuzkingnovel?)"
          : res.status === 422
            ? "workflow sem workflow_dispatch na branch main, ou ref inválida"
            : "resposta inesperada do GitHub";
    const reason = `GitHub respondeu HTTP ${res.status} (${hint}). ${detail}`.trim();
    console.warn(`[dispatch] tradutor não acordado: ${reason}`);
    return { woken: false, reason };
  } catch (err) {
    const reason = `erro de rede ao chamar o GitHub: ${
      err instanceof Error ? err.message : "desconhecido"
    }`;
    console.warn(`[dispatch] tradutor não acordado: ${reason}`);
    return { woken: false, reason };
  }
}

export async function wakeTranslator(): Promise<boolean> {
  return (await wakeTranslatorDetailed()).woken;
}
