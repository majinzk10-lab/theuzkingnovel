import Link from "next/link";
import { Search, X } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { NovelCard } from "@/components/NovelCard";
import { ContinueReading } from "@/components/ContinueReading";
import { MyShelf } from "@/components/MyShelf";
import { BibliotecaSearchBar } from "@/components/BibliotecaSearchBar";
import { listNovels, getNovelStats } from "@/lib/data";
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

  // Modo busca: tocar na barra de pesquisa (ou usar filtros) mostra
  // todas as obras do site para pesquisar. Fora dele, a Biblioteca
  // mostra só o que a pessoa está lendo e os favoritos.
  const searching =
    params.busca === "1" ||
    params.foco === "busca" ||
    Boolean(params.q) ||
    Boolean(genre) ||
    Boolean(age) ||
    Boolean(status) ||
    sort !== "atualizacao";

  if (!searching) {
    return (
      <div className="space-y-6">
        <h1 className="page-title">Biblioteca</h1>
        <BibliotecaSearchBar />
        <ContinueReading />
        <MyShelf />
      </div>
    );
  }

  const all = await listNovels(200);
  let novels = all;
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
  const stats = await getNovelStats(novels.map((n) => n.id));

  const ageChips = [
    { label: "Todas", value: "" },
    { label: "Livre", value: "regular" },
    { label: "+18", value: "adult" },
  ];
  const chipHref = (value: string) => {
    const next = new URLSearchParams();
    next.set("busca", "1");
    if (params.q) next.set("q", params.q);
    if (genre) next.set("genero", genre);
    if (status) next.set("status", status);
    if (sort !== "atualizacao") next.set("ordenar", sort);
    if (value) next.set("idade", value);
    return `/biblioteca?${next.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-baseline gap-3">
        <h1 className="page-title">Pesquisar</h1>
        <p className="text-sm text-dim">
          {novels.length} {novels.length === 1 ? "obra" : "obras"}
          {novels.length !== all.length ? ` de ${all.length}` : ""}
        </p>
        <Link
          href="/biblioteca"
          className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-accent hover:underline"
        >
          <X className="h-4 w-4" aria-hidden />
          Fechar busca
        </Link>
      </div>

      <form className="panel space-y-3 p-3.5">
        <input type="hidden" name="busca" value="1" />
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-dim"
            aria-hidden
          />
          <input
            name="q"
            defaultValue={params.q ?? ""}
            placeholder="Buscar por título ou autor"
            autoFocus={params.foco === "busca"}
            className="input pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ageChips.map((chip) => (
            <Link
              key={chip.label}
              href={chipHref(chip.value)}
              aria-current={age === chip.value ? "true" : undefined}
              className={`chip ${age === chip.value ? "chip-active" : ""} ${
                chip.label === "+18" && age !== chip.value ? "text-red-400" : ""
              }`}
            >
              {chip.label}
            </Link>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <select name="genero" defaultValue={genre} className="input px-2" aria-label="Categoria">
            <option value="">Categoria</option>
            {GENRES.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <select name="status" defaultValue={status} className="input px-2" aria-label="Status">
            <option value="">Status</option>
            <option value="ongoing">Em andamento</option>
            <option value="completed">Concluída</option>
            <option value="hiatus">Hiato</option>
          </select>
          <select name="ordenar" defaultValue={sort} className="input px-2" aria-label="Ordenar">
            <option value="atualizacao">Atualização</option>
            <option value="recentes">Recém-adicionadas</option>
            <option value="titulo">Título (A–Z)</option>
          </select>
        </div>
        {age && <input type="hidden" name="idade" value={age} />}
        <button className="btn-primary w-full sm:w-auto">Pesquisar</button>
      </form>

      {novels.length === 0 ? (
        <EmptyState title="Nenhuma novel encontrada">
          Tente outra busca ou volte mais tarde — o catálogo cresce com a comunidade.
        </EmptyState>
      ) : (
        <div className="grid grid-cols-3 gap-x-3.5 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
          {novels.map((novel) => (
            <NovelCard key={novel.id} novel={novel} stats={stats.get(novel.id)} />
          ))}
        </div>
      )}
    </div>
  );
}
