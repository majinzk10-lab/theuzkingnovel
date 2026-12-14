import { TranslationPanel } from "@/components/TranslationPanel";
import { getRanking } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function TraducaoPage() {
  const ranking = await getRanking(10);
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-black">Tradução</h1>
      <TranslationPanel />
      <section className="rounded-2xl border border-white/10 bg-graphite-900 p-5">
        <h2 className="font-bold">Ranking dos maiores doadores de API</h2>
        <p className="mt-1 text-sm text-white/60">Só os números de quem doou/traduziu.</p>
        {ranking.length === 0 ? (
          <p className="mt-3 text-sm text-white/55">Ninguém no ranking ainda.</p>
        ) : (
          <ol className="mt-4 space-y-2 text-sm">
            {ranking.map((row, i) => (
              <li key={row.user_id} className="flex items-baseline justify-between gap-3">
                <span className="truncate font-medium">
                  <span className="text-white/45 mr-2">{i + 1}º</span>
                  {row.username}
                </span>
                <span className="text-xs text-white/55 whitespace-nowrap">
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
