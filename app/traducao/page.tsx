import { Crown } from "lucide-react";
import { TranslationPanel } from "@/components/TranslationPanel";
import { getRanking } from "@/lib/data";

export const dynamic = "force-dynamic";

const MEDALS = ["text-amber-400", "text-slate-300", "text-amber-700"];

export default async function TraducaoPage() {
  const ranking = await getRanking(10);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Tradução com a NVIDIA</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-dim">
          Cadastre só a sua chave: o Nemotron 3.5 Lightning traduz e o
          FLUX.2-klein-4B gera as imagens, tudo no mesmo trabalho, em segundo
          plano. Você navega e lê enquanto a obra traduz.
        </p>
      </div>
      <TranslationPanel />
      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <Crown className="h-5 w-5 text-amber-400" aria-hidden />
          Ranking dos maiores doadores de API
        </h2>
        <p className="mt-1 text-sm text-dim">Só os números de quem doou/traduziu.</p>
        {ranking.length === 0 ? (
          <p className="mt-3 text-sm text-dim">Ninguém no ranking ainda.</p>
        ) : (
          <ol className="mt-3 divide-y divide-line/70">
            {ranking.map((row, i) => (
              <li
                key={row.user_id}
                className="flex items-baseline justify-between gap-3 py-2.5"
              >
                <span className="min-w-0 truncate text-sm font-medium">
                  <span className={`mr-2 font-black ${MEDALS[i] ?? "text-dim"}`}>
                    {i + 1}º
                  </span>
                  {row.username}
                </span>
                <span className="shrink-0 text-xs text-dim">
                  {row.chapters_translated} cap. ·{" "}
                  {row.chars_translated.toLocaleString("pt-BR")} caracteres ·{" "}
                  {row.novels_count} obra(s) · {row.donations_count} doação(ões)
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
