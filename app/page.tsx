import Link from "next/link";
import { ChevronRight, Crown } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { NovelCard } from "@/components/NovelCard";
import { FeaturedNovel } from "@/components/FeaturedNovel";
import {
  listNovels,
  listRecentReleases,
  getRanking,
  getNovelStats,
  type NovelStats,
  type ReleaseItem,
} from "@/lib/data";
import { GENRES, type Novel, type RankingRow } from "@/lib/types";
import { GUIDE_STEPS } from "@/lib/guide";
import { relativeTime } from "@/lib/time";

export const dynamic = "force-dynamic";

const RELEASE_BADGES: Record<ReleaseItem["kind"], { label: string; className: string }> = {
  translation: { label: "Tradução", className: "bg-primary/20 text-violet-300" },
  new_novel: { label: "Nova obra", className: "bg-accent/15 text-accent" },
  new_chapter: { label: "Novo capítulo", className: "bg-emerald-500/15 text-emerald-300" },
};

function ReleasesColumn({ releases }: { releases: ReleaseItem[] }) {
  return (
    <section aria-label="Lançamentos e atualizações" className="panel p-4">
      <h2 className="section-title">Lançamentos e atualizações</h2>
      {releases.length === 0 ? (
        <p className="mt-2 text-sm text-dim">
          Nada por aqui ainda. Quando uma obra for adicionada ou traduzida,
          aparece nesta coluna.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line/70">
          {releases.map((r) => {
            const badge = RELEASE_BADGES[r.kind];
            return (
              <li key={r.key}>
                <Link
                  href={
                    r.chapter_number !== null
                      ? `/ler/${r.novel_id}/${r.chapter_number}`
                      : `/obra/${r.novel_id}`
                  }
                  className="block py-2.5 hover:text-accent"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <span className="truncate text-sm font-semibold">{r.novel_title}</span>
                    {r.is_adult && (
                      <span className="shrink-0 rounded bg-red-500 px-1 py-px text-[9px] font-black text-white">
                        +18
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block truncate text-xs text-dim">
                    {r.chapter_number !== null
                      ? `Capítulo ${r.chapter_number}${r.chapter_title ? ` — ${r.chapter_title}` : ""} · `
                      : ""}
                    {relativeTime(r.at)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const MEDALS = ["text-amber-400", "text-slate-300", "text-amber-700"];

function RankingPanel({ ranking }: { ranking: RankingRow[] }) {
  return (
    <section aria-label="Ranking de colaboradores" className="panel p-4">
      <h2 className="section-title flex items-center gap-2">
        <Crown className="h-5 w-5 text-amber-400" aria-hidden />
        Quem já ajudou a traduzir
      </h2>
      {ranking.length === 0 ? (
        <p className="mt-2 text-sm text-dim">
          O ranking aparece quando os primeiros colaboradores ajudarem a
          traduzir.
        </p>
      ) : (
        <ol className="mt-3 divide-y divide-line/70">
          {ranking.slice(0, 5).map((row, i) => (
            <li key={row.user_id} className="flex items-baseline justify-between gap-3 py-2.5">
              <span className="min-w-0 truncate text-sm font-medium">
                <span className={`mr-2 font-black ${MEDALS[i] ?? "text-dim"}`}>{i + 1}º</span>
                {row.username}
              </span>
              <span className="shrink-0 text-right text-sm font-semibold">
                {row.chapters_translated} capítulo(s)
              </span>
            </li>
          ))}
        </ol>
      )}
      <Link
        href="/traducao"
        className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-accent hover:underline"
      >
        Ver ranking completo
        <ChevronRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}

function NovelRail({
  title,
  novels,
  stats,
}: {
  title: string;
  novels: Novel[];
  stats: Map<string, NovelStats>;
}) {
  if (novels.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="section-title mb-3">{title}</h2>
      <div className="rail -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1">
        {novels.map((novel) => (
          <div key={novel.id} className="w-28 shrink-0 sm:w-36">
            <NovelCard novel={novel} stats={stats.get(novel.id)} />
          </div>
        ))}
      </div>
    </section>
  );
}

export default async function HomePage() {
  const [novels, releases, ranking] = await Promise.all([
    listNovels(48),
    listRecentReleases(8),
    getRanking(5),
  ]);
  const stats = await getNovelStats(novels.map((n) => n.id));

  const byUpdated = [...novels].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const byCreated = [...novels].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const rated = novels
    .filter((n) => (stats.get(n.id)?.rating_count ?? 0) > 0)
    .sort(
      (a, b) =>
        (stats.get(b.id)?.rating_avg ?? 0) - (stats.get(a.id)?.rating_avg ?? 0),
    );
  // Populares sem inventar leitura: quem tem mais avaliações e capítulos.
  const popular = [...novels].sort((a, b) => {
    const sa = stats.get(a.id);
    const sb = stats.get(b.id);
    const scoreA = (sa?.rating_count ?? 0) * 100 + (sa?.chapters_count ?? 0);
    const scoreB = (sb?.rating_count ?? 0) * 100 + (sb?.chapters_count ?? 0);
    return scoreB - scoreA;
  });
  // Recomendações: gêneros das mais bem avaliadas; sem avaliação, recentes.
  const topGenres = new Set(rated.slice(0, 3).flatMap((n) => n.genres ?? []));
  const recommendations =
    topGenres.size > 0
      ? novels.filter(
          (n) =>
            !rated.slice(0, 3).some((r) => r.id === n.id) &&
            (n.genres ?? []).some((g) => topGenres.has(g)),
        )
      : byCreated.slice(1, 9);
  const categories = ["+18", ...GENRES.filter((g) => g !== "+18")];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-7">
        <FeaturedNovel fallback={byUpdated.find((n) => !n.is_adult) ?? byUpdated[0] ?? null} />

        {/* No celular a coluna vem logo depois do destaque. */}
        <div className="lg:hidden">
          <ReleasesColumn releases={releases} />
        </div>

        {/* Abas por tipo: Novels, Mangás, Manhwas e Manhuas. */}
        {novels.length > 0 &&
          (
            [
              ["Novels", (n: Novel) =>
                !["Mangá", "Manhwa", "Manhua"].some((t) =>
                  n.genres?.includes(t),
                )],
              ["Mangás", (n: Novel) => n.genres?.includes("Mangá")],
              ["Manhwas", (n: Novel) => n.genres?.includes("Manhwa")],
              ["Manhuas", (n: Novel) => n.genres?.includes("Manhua")],
            ] as [string, (n: Novel) => boolean][]
          ).map(([title, filter]) => {
            const list = byUpdated.filter(filter).slice(0, 12);
            return list.length > 0 ? (
              <NovelRail key={title} title={title} novels={list} stats={stats} />
            ) : null;
          })}

        <section aria-label="Guia do site" className="panel p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="section-title">Guia do site</h2>
            <Link
              href="/guia"
              className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-accent hover:underline"
            >
              Guia completo
              <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
          <ol className="mt-3 grid gap-2 sm:grid-cols-2">
            {GUIDE_STEPS.map((step) => (
              <li key={step.title}>
                <Link
                  href={step.href}
                  className="block rounded-xl border border-line bg-surface2 px-3.5 py-3 text-sm font-medium hover:border-primary/60"
                >
                  {step.title}
                </Link>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label="Categorias">
          <h2 className="section-title mb-3">Categorias</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {categories.map((genre) => {
              const count =
                genre === "+18"
                  ? novels.filter((n) => n.is_adult).length
                  : novels.filter((n) => n.genres?.includes(genre)).length;
              return (
                <Link
                  key={genre}
                  href={
                    genre === "+18"
                      ? "/biblioteca?idade=adult"
                      : `/biblioteca?genero=${encodeURIComponent(genre)}`
                  }
                  className={`rounded-xl border px-2 py-3 text-center transition hover:border-primary/60 ${
                    genre === "+18"
                      ? "border-red-500/50 bg-red-500/10"
                      : "border-line bg-surface"
                  }`}
                >
                  <span
                    className={`block truncate text-sm font-semibold ${
                      genre === "+18" ? "text-red-400" : ""
                    }`}
                  >
                    {genre}
                  </span>
                  <span className="text-[11px] text-dim">{count} obra(s)</span>
                </Link>
              );
            })}
          </div>
        </section>

        <RankingPanel ranking={ranking} />

        {novels.length === 0 ? (
          <EmptyState title="Nenhuma novel publicada ainda">
            Quando as primeiras obras forem adicionadas e publicadas, elas
            aparecem aqui.
          </EmptyState>
        ) : (
          <>
            <NovelRail title="Populares" novels={popular.slice(0, 12)} stats={stats} />
            <NovelRail
              title="Atualizadas recentemente"
              novels={byUpdated.slice(0, 12)}
              stats={stats}
            />
            <NovelRail
              title="Recém-adicionadas"
              novels={byCreated.slice(0, 12)}
              stats={stats}
            />
            <NovelRail title="Mais bem avaliadas" novels={rated.slice(0, 12)} stats={stats} />
            <NovelRail
              title="Recomendações"
              novels={recommendations.slice(0, 12)}
              stats={stats}
            />
          </>
        )}
      </div>

      {/* No computador a coluna fica lateral, à direita. */}
      <aside className="hidden lg:block">
        <div className="sticky top-20">
          <ReleasesColumn releases={releases} />
        </div>
      </aside>
    </div>
  );
}
