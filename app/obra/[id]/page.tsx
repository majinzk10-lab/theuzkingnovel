import Link from "next/link";
import { notFound } from "next/navigation";
import { AgeGate } from "@/components/AgeGate";
import { Comments } from "@/components/Comments";
import { EmptyState } from "@/components/EmptyState";
import { NovelActions } from "@/components/NovelActions";
import { getNovel, listChapters, getTranslationCredits } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export default async function ObraPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!isSupabaseConfigured()) {
    return (
      <EmptyState title="Obra indisponível no momento">
        O catálogo aparece aqui quando o Supabase estiver configurado.
      </EmptyState>
    );
  }
  const novel = await getNovel(id);
  if (!novel) notFound();
  const [chapters, credits] = await Promise.all([
    listChapters(id),
    getTranslationCredits(id),
  ]);

  const content = (
    <div className="space-y-6">
      <section className="flex gap-4">
        <div className="relative w-32 sm:w-40 shrink-0 aspect-[3/4] rounded-xl overflow-hidden bg-graphite-700">
          {novel.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={novel.cover_url}
              alt={`Capa de ${novel.title}`}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full flex items-center justify-center p-3 text-center font-bold text-white/70 bg-gradient-to-br from-royal-blue/30 via-graphite-800 to-royal-purple/30">
              {novel.title}
            </div>
          )}
          {novel.is_adult && (
            <span className="absolute top-2 right-2 rounded bg-royal-red px-1.5 py-0.5 text-[10px] font-black text-white">
              +18
            </span>
          )}
        </div>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black leading-tight">{novel.title}</h1>
          {novel.author && <p className="mt-1 text-sm text-white/60">{novel.author}</p>}
          <p className="mt-2 text-xs text-white/50">
            {chapters.length} capítulo(s)
            {novel.original_language ? ` · idioma original: ${novel.original_language}` : ""}
            {novel.status ? ` · ${novel.status}` : ""}
          </p>
          {novel.genres?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {novel.genres.map((g) => (
                <Link
                  key={g}
                  href={`/biblioteca?genero=${encodeURIComponent(g)}`}
                  className="rounded-full border border-white/15 px-2.5 py-1 text-[11px] hover:border-royal-purple"
                >
                  {g}
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {novel.synopsis && (
        <section aria-label="Sinopse">
          <h2 className="font-bold mb-2">Sinopse</h2>
          <p className="text-sm leading-relaxed text-white/80 whitespace-pre-line">
            {novel.synopsis}
          </p>
        </section>
      )}

      <section
        aria-label="Tradução desta obra"
        className="rounded-2xl border border-white/10 bg-graphite-900 p-4"
      >
        <h2 className="font-bold">Tradução desta obra</h2>
        {credits.length === 0 ? (
          <p className="mt-2 text-sm text-white/55">
            Ninguém traduziu esta obra ainda. Quem usar a própria chave NVIDIA
            aparece aqui, com os números.
          </p>
        ) : (
          <ul className="mt-3 space-y-2 text-sm">
            {credits.map((c) => (
              <li key={c.user_id} className="flex justify-between gap-2">
                <span className="font-medium truncate">{c.username}</span>
                <span className="text-xs text-white/55 whitespace-nowrap">
                  {c.chapters_count} capítulo(s) · {c.chars_count.toLocaleString("pt-BR")} caracteres
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <NovelActions novelId={novel.id} firstChapter={chapters[0]?.number ?? null} />

      <section aria-label="Capítulos">
        <h2 className="font-bold mb-3">Capítulos</h2>
        {chapters.length === 0 ? (
          <EmptyState title="Nenhum capítulo ainda" />
        ) : (
          <ol className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-graphite-900">
            {chapters.map((chapter) => (
              <li key={chapter.id}>
                <Link
                  href={`/ler/${novel.id}/${chapter.number}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-white/5"
                >
                  <span className="truncate">
                    <span className="text-white/45 mr-2">{chapter.number}</span>
                    {chapter.title}
                  </span>
                  <span
                    className={`shrink-0 text-[11px] rounded-full px-2 py-0.5 ${
                      chapter.is_translated
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-white/10 text-white/55"
                    }`}
                  >
                    {chapter.is_translated ? "Traduzido" : "Original"}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>

      <Comments novelId={novel.id} />

      <p className="text-xs text-white/40">
        Obra publicada com declaração de direitos do usuário que a adicionou.{" "}
        <Link href="/direitos" className="text-royal-purple hover:underline">
          Denunciar ou pedir remoção
        </Link>
      </p>
    </div>
  );

  return novel.is_adult ? <AgeGate>{content}</AgeGate> : content;
}
