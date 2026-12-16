import { Crown } from "lucide-react";
import { TranslationPanel } from "@/components/TranslationPanel";
import { getRanking } from "@/lib/data";

export const dynamic = "force-dynamic";

const MEDALS = ["text-amber-400", "text-slate-300", "text-amber-700"];

export default async function TraducaoPage() {
  const ranking = await getRanking(5);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Tradução</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-dim">
          Quem traduz os capítulos é o Muse, depois que o admin aprova a
          tradução da obra. Aqui você cadastra sua chave NVIDIA, que serve
          para gerar a capa das obras com IA.
        </p>
      </div>
      <TranslationPanel />
      <section className="panel p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <Crown className="h-5 w-5 text-amber-400" aria-hidden />
          Quem já ajudou a traduzir
        </h2>
        <p className="mt-1 text-sm text-dim">Top 5 de quem mais ajudou a traduzir até aqui.</p>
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
                <span className="shrink-0 text-right text-sm font-semibold">
                  {row.chapters_translated} capítulo(s)
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
