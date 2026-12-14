import { EmptyState } from "@/components/EmptyState";
import { NovelCard } from "@/components/NovelCard";
import { ContinueReading } from "@/components/ContinueReading";
import { MyShelf } from "@/components/MyShelf";
import { listNovels } from "@/lib/data";
import { GENRES } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function BibliotecaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const q = (params.q ?? "").toLowerCase();
  const genre = params.genero ?? "";
  const age = params.idade ?? "";
  const status = params.status ?? "";
  const sort = params.ordenar ?? "atualizacao";

  let novels = await listNovels(200);
  if (q) {
    novels = novels.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.author ?? "").toLowerCase().includes(q),
    );
  }
  if (genre) novels = novels.filter((n) => n.genres?.includes(genre));
  if (age === "adult") novels = novels.filter((n) => n.is_adult);
  if (age === "regular") novels = novels.filter((n) => !n.is_adult);
  if (status) novels = novels.filter((n) => n.status === status);
  if (sort === "titulo") novels.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
  if (sort === "recentes") {
    novels.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  const selectClass =
    "rounded-lg bg-graphite-800 border border-white/10 px-2 py-2 text-sm";

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-black">Biblioteca</h1>

      <ContinueReading />
      {params.estante === "1" && <MyShelf />}

      <form className="rounded-2xl border border-white/10 bg-graphite-900 p-3 grid grid-cols-2 sm:grid-cols-5 gap-2">
        <input
          name="q"
          defaultValue={params.q ?? ""}
          placeholder="Título ou autor…"
          autoFocus={params.foco === "busca"}
          className="col-span-2 sm:col-span-1 rounded-lg bg-graphite-800 border border-white/10 px-3 py-2 text-sm outline-none focus:border-royal-purple"
        />
        <select name="genero" defaultValue={genre} className={selectClass} aria-label="Gênero">
          <option value="">Todos os gêneros</option>
          {GENRES.map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        <select name="idade" defaultValue={age} className={selectClass} aria-label="Idade">
          <option value="">Todas as idades</option>
          <option value="regular">Sem +18</option>
          <option value="adult">Só +18</option>
        </select>
        <select name="status" defaultValue={status} className={selectClass} aria-label="Status">
          <option value="">Qualquer status</option>
          <option value="ongoing">Em andamento</option>
          <option value="completed">Concluída</option>
          <option value="hiatus">Hiato</option>
        </select>
        <select name="ordenar" defaultValue={sort} className={selectClass} aria-label="Ordenar">
          <option value="atualizacao">Atualização</option>
          <option value="recentes">Recém-adicionadas</option>
          <option value="titulo">Título (A–Z)</option>
        </select>
        <button className="col-span-2 sm:col-span-5 rounded-lg bg-royal-purple px-4 py-2 text-sm font-semibold">
          Pesquisar
        </button>
      </form>

      {novels.length === 0 ? (
        <EmptyState title="Nenhuma novel encontrada">
          Tente outra busca ou volte mais tarde — o catálogo cresce com a comunidade.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
          {novels.map((novel) => (
            <NovelCard key={novel.id} novel={novel} />
          ))}
        </div>
      )}
    </div>
  );
}
