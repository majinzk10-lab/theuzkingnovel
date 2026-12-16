import { notFound } from "next/navigation";
import { AgeGate } from "@/components/AgeGate";
import { EmptyState } from "@/components/EmptyState";
import { Reader } from "@/components/Reader";
import { PendingChapterGate } from "@/components/PendingChapterGate";
import { ViewCounter } from "@/components/CoverAndViews";
import { getChapter, getNovel, listChapters } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

/** A rota usa o número do capítulo: /ler/[novelId]/[número]. */
export default async function LerPage({
  params,
  searchParams,
}: {
  params: Promise<{ novelId: string; chapterId: string }>;
  searchParams: Promise<{ v?: string }>;
}) {
  const { novelId, chapterId } = await params;
  const { v } = await searchParams;
  const initialVersion =
    v === "original"
      ? "original"
      : v === "traduzido"
        ? "traduzido"
        : v === "navegador"
          ? "navegador"
          : null;
  const number = Number(chapterId);
  if (!isSupabaseConfigured() || !Number.isInteger(number)) {
    return (
      <EmptyState title="Leitor indisponível no momento">
        Os capítulos aparecem aqui quando o Supabase estiver configurado.
      </EmptyState>
    );
  }
  const [novel, result, chapters] = await Promise.all([
    getNovel(novelId),
    getChapter(novelId, number),
    listChapters(novelId),
  ]);
  if (!novel) notFound();
  if (!novel.published) {
    return <PendingChapterGate novelId={novelId} chapterNumber={number} />;
  }
  if (!result) notFound();
  const { chapter, images } = result;
  const numbers = chapters.map((c) => c.number).sort((a, b) => a - b);
  const idx = numbers.indexOf(number);

  const reader = (
    <>
    <ViewCounter novelId={novelId} chapterId={chapter.id} />
    <Reader
      novelId={novelId}
      chapterId={chapter.id}
      novelTitle={novel.title}
      chapterNumber={chapter.number}
      chapterTitle={chapter.title}
      translatedText={chapter.is_translated ? chapter.translated_text : null}
      originalText={chapter.original_text ?? chapter.translated_text ?? ""}
      originalLanguage={novel.original_language}
      initialVersion={initialVersion}
      isTranslated={chapter.is_translated}
      images={images}
      prevChapter={idx > 0 ? numbers[idx - 1] : null}
      nextChapter={idx >= 0 && idx < numbers.length - 1 ? numbers[idx + 1] : null}
      chapters={chapters.map((c) => ({
        number: c.number,
        title: c.title,
        is_translated: c.is_translated,
      }))}
    />
    </>
  );

  // O leitor é tela cheia (sem invólucro); a confirmação +18 ganha respiro próprio.
  return novel.is_adult ? (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <AgeGate>{reader}</AgeGate>
    </div>
  ) : (
    reader
  );
}
