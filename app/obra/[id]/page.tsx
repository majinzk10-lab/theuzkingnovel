import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BookOpen, Globe, Star } from "lucide-react";
import { AgeGate } from "@/components/AgeGate";
import { DownloadOffline } from "@/components/Offline";
import { GenerateCover, ViewCounter, ViewsLabel } from "@/components/CoverAndViews";
import { ChapterList } from "@/components/ChapterList";
import { Comments } from "@/components/Comments";
import { EmptyState } from "@/components/EmptyState";
import { NovelActions } from "@/components/NovelActions";
import { TranslationApprovalBanner } from "@/components/TranslationApprovalBanner";
import { PendingNovelGate } from "@/components/PendingNovelGate";
import { NovelCover } from "@/components/NovelCard";
import {
  getNovel,
  listChapters,
  getTranslationCredits,
  getNovelStats,
} from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  ongoing: "Em andamento",
  completed: "Concluída",
  hiatus: "Hiato",
};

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
  if (!novel.published) return <PendingNovelGate novelId={id} />;
  const [chapters, credits, statsMap] = await Promise.all([
    listChapters(id),
    getTranslationCredits(id),
    getNovelStats([id]),
  ]);
  const stats = statsMap.get(id);
  const translatedCount = chapters.filter((c) => c.is_translated).length;

  const content = (
    <div className="space-y-6">
      <ViewCounter novelId={novel.id} />
      <Link
        href="/biblioteca"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-dim hover:text-accent"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        Voltar
      </Link>

      <section className="flex gap-4 sm:gap-5">
        <div className="w-32 shrink-0 sm:w-40">
          <NovelCover novel={novel} />
          {novel.status !== "completed" &&
            !(chapters.length > 0 && translatedCount === chapters.length) && (
              <GenerateCover novelId={novel.id} ownerId={novel.owner_id} adminLocked={Boolean((novel as { admin_locked?: boolean }).admin_locked)} />
            )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="font-serif text-2xl font-bold leading-tight sm:text-3xl">
            {novel.title}
          </h1>
          <p className="mt-1.5 text-sm text-dim">
            {novel.author ? (
              <>
                por <span className="font-medium text-ink">{novel.author}</span>
                {" · "}
              </>
            ) : null}
            <span className="font-semibold text-accent">
              {novel.genres?.find((g) =>
                ["Manhwa", "Mangá", "Manhua", "Novel"].includes(g),
              ) ?? "Novel"}
            </span>
          </p>
          {novel.genres?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {novel.genres.map((g) => (
                <Link
                  key={g}
                  href={
                    g === "+18"
                      ? "/biblioteca?idade=adult"
                      : `/biblioteca?genero=${encodeURIComponent(g)}`
                  }
                  className={`chip px-2.5 py-1 ${
                    g === "+18" ? "border-red-500/60 font-bold text-red-400" : ""
                  }`}
                >
                  {g}
                </Link>
              ))}
            </div>
          )}
          <dl className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-dim">
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="h-4 w-4" aria-hidden />
              {chapters.length} capítulo(s)
              {translatedCount > 0 ? ` · ${translatedCount} traduzido(s)` : ""}
            </span>
            <ViewsLabel count={novel.views_count ?? 0} />
            {stats?.rating_avg != null ? (
              <span className="inline-flex items-center gap-1.5">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden />
                {stats.rating_avg.toLocaleString("pt-BR", {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}{" "}
                ({stats.rating_count} avaliação(ões))
              </span>
            ) : (
              <span>Sem avaliações ainda — avalie abaixo</span>
            )}
            {novel.original_language && (
              <span className="inline-flex items-center gap-1.5">
                <Globe className="h-4 w-4" aria-hidden />
                Idioma original: {novel.original_language}
              </span>
            )}
            {novel.status && <span>{STATUS_LABELS[novel.status] ?? novel.status}</span>}
          </dl>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <NovelActions
          novelId={novel.id}
          firstChapter={chapters[0]?.number ?? null}
          totalChapters={chapters.length}
          translatedCount={translatedCount}
          ownerId={(novel as { owner_id?: string }).owner_id ?? null}
          translationStatus={novel.translation_status ?? "approved"}
          novelStatus={novel.status}
          isImageWork={(novel.genres ?? []).some((g) =>
            ["Manhwa", "Mangá", "Manhua"].includes(g),
          )}
        />
        <DownloadOffline
          novelId={novel.id}
          chapterNumbers={chapters.map((c) => c.number)}
        />
      </div>

      <TranslationApprovalBanner
        novelId={novel.id}
        translationStatus={novel.translation_status ?? "approved"}
      />

      <section aria-label="Sinopse" className="panel p-4 sm:p-5">
        <h2 className="section-title">Sinopse</h2>
        {novel.synopsis ? (
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink/90">
            {novel.synopsis}
          </p>
        ) : (
          <p className="mt-2 text-sm text-dim">Sem sinopse ainda.</p>
        )}

        <div className="mt-4 rounded-xl border border-line bg-surface2 p-4">
          <h3 className="text-sm font-bold">Tradução desta obra</h3>
          {credits.length === 0 ? (
            <p className="mt-1.5 text-sm text-dim">
              Ninguém traduziu esta obra ainda. A tradução é feita pelo
              Muse depois da aprovação do admin; quem ajudar a traduzir
              aparece aqui, com os números.
            </p>
          ) : (
            <ul className="mt-2.5 space-y-2 text-sm">
              {credits.map((c) => (
                <li key={`${c.user_id}-${c.provider ?? "nvidia"}`} className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-medium">
                    {c.username}
                    {c.provider ? (
                      <span className="ml-2 rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-dim">
                        {c.provider === "gemini" ? "Gemini" : "NVIDIA"}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-dim">
                    {c.chapters_count} capítulo(s) ·{" "}
                    {c.chars_count.toLocaleString("pt-BR")} caracteres
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-label="Capítulos">
        <h2 className="section-title mb-3">
          Capítulos{" "}
          <span className="text-sm font-medium text-dim">({chapters.length})</span>
        </h2>
        {chapters.length === 0 ? (
          <EmptyState title="Nenhum capítulo ainda" />
        ) : (
          <ChapterList novelId={novel.id} chapters={chapters} />
        )}
      </section>

      <Comments novelId={novel.id} />

      <p className="text-xs text-dim/80">
        Obra publicada com declaração de direitos do usuário que a adicionou.{" "}
        <Link href="/direitos" className="text-accent hover:underline">
          Denunciar ou pedir remoção
        </Link>
      </p>
    </div>
  );

  return novel.is_adult ? <AgeGate>{content}</AgeGate> : content;
}
