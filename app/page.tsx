import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { NovelCard } from "@/components/NovelCard";
import { ContinueReading } from "@/components/ContinueReading";
import { listNovels, listRecentReleases, getRanking } from "@/lib/data";
import { GENRES } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [novels, releases, ranking] = await Promise.all([
    listNovels(48),
    listRecentReleases(15),
    getRanking(5),
  ]);
  const adult = novels.filter((n) => n.is_adult);
  const regular = novels.filter((n) => !n.is_adult);

  return (
    <div className="space-y-8">
      <section className="rounded-2xl bg-gradient-to-br from-royal-blue/25 via-graphite-900 to-royal-purple/25 border border-white/10 p-5">
        <h1 className="text-xl sm:text-2xl font-black">
          Novels traduzidas pela comunidade, com imagens geradas por IA
        </h1>
        <p className="mt-2 text-sm text-white/70 max-w-2xl">
          Só obras próprias, licenciadas, autorizadas ou em domínio público.
          Cadastre sua chave NVIDIA, traduza em segundo plano e leia enquanto isso.
        </p>
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <Link href="/biblioteca" className="rounded-full bg-white text-black px-4 py-2 font-semibold">
            Explorar a biblioteca
          </Link>
          <Link href="/guia" className="rounded-full border border-white/25 px-4 py-2 font-semibold">
            Como funciona
          </Link>
        </div>
      </section>

      <ContinueReading />

      <section aria-label="Categorias">
        <h2 className="mb-3 font-bold">Categorias</h2>
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {GENRES.map((genre) => {
            const count = novels.filter((n) => n.genres?.includes(genre)).length;
            return (
              <Link
                key={genre}
                href={`/biblioteca?genero=${encodeURIComponent(genre)}`}
                className="rounded-xl border border-white/10 bg-graphite-800 px-2 py-3 text-center hover:border-royal-purple/60"
              >
                <span className={`block text-sm font-semibold ${genre === "+18" ? "text-royal-red" : ""}`}>
                  {genre}
                </span>
                <span className="text-[11px] text-white/45">{count} obra(s)</span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-[1fr_300px]">
        <section aria-label="Novels em destaque">
          <h2 className="mb-3 font-bold">Atualizadas recentemente</h2>
          {regular.length === 0 ? (
            <EmptyState title="Nenhuma novel publicada ainda">
              Quando as primeiras obras forem adicionadas e publicadas, elas aparecem aqui.
            </EmptyState>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {regular.slice(0, 12).map((novel) => (
                <NovelCard key={novel.id} novel={novel} />
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <section aria-label="Traduções e lançamentos" className="rounded-2xl border border-white/10 bg-graphite-900 p-4">
            <h2 className="font-bold">Traduções e lançamentos</h2>
            {releases.length === 0 ? (
              <p className="mt-2 text-sm text-white/55">
                Nenhum capítulo traduzido publicado ainda.
              </p>
            ) : (
              <ul className="mt-3 space-y-3 text-sm">
                {releases.map((r) => (
                  <li key={r.chapter_id}>
                    <Link
                      href={`/ler/${r.novel_id}/${r.chapter_number}`}
                      className="hover:text-royal-purple"
                    >
                      <span className="font-medium">{r.novel_title}</span>
                      {r.is_adult && (
                        <span className="ml-2 rounded bg-royal-red px-1 text-[10px] font-black text-white">+18</span>
                      )}
                      <span className="block text-xs text-white/50">
                        Capítulo {r.chapter_number} — {r.chapter_title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Ranking de doadores de API" className="rounded-2xl border border-white/10 bg-graphite-900 p-4">
            <h2 className="font-bold">Maiores doadores de API</h2>
            {ranking.length === 0 ? (
              <p className="mt-2 text-sm text-white/55">
                O ranking aparece quando alguém traduzir com a própria chave NVIDIA.
              </p>
            ) : (
              <ol className="mt-3 space-y-2 text-sm">
                {ranking.map((row, i) => (
                  <li key={row.user_id} className="flex items-baseline justify-between gap-2">
                    <span className="truncate">
                      <span className="text-white/45 mr-2">{i + 1}º</span>
                      {row.username}
                    </span>
                    <span className="text-xs text-white/55 whitespace-nowrap">
                      {row.chapters_translated} cap. · {row.chars_translated.toLocaleString("pt-BR")} caracteres
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <Link href="/traducao" className="mt-3 inline-block text-xs text-royal-purple hover:underline">
              Ver ranking completo
            </Link>
          </section>
        </aside>
      </div>

      {adult.length > 0 && (
        <section aria-label="Categoria +18">
          <h2 className="mb-3 font-bold">
            Categoria <span className="text-royal-red">+18</span>
          </h2>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
            {adult.slice(0, 12).map((novel) => (
              <NovelCard key={novel.id} novel={novel} />
            ))}
          </div>
          <p className="mt-2 text-xs text-white/45">
            Capas borradas e confirmação de idade antes de abrir.
          </p>
        </section>
      )}
    </div>
  );
}
