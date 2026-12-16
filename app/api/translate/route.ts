import { NextResponse } from "next/server";

/**
 * A tradução automática por máquinas foi desativada (decisão do dono
 * do site em 15/12/2026). Quem traduz é o Muse, depois da aprovação
 * do admin, importando as traduções prontas.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        "A tradução automática por máquinas foi desativada. A tradução é feita pelo Muse depois da aprovação do admin; enquanto isso, leia com o tradutor do navegador no capítulo.",
    },
    { status: 410 },
  );
}
