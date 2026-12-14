import { notFound } from "next/navigation";
import { AgeGate } from "@/components/AgeGate";
import { EmptyState } from "@/components/EmptyState";
import { Reader } from "@/components/Reader";
import { getChapter, getNovel, listChapters } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

/** A rota usa o número do capítulo: /ler/[novelId]/[número]. */
export default async function LerPage({
  params,
}: {
  params: Promise<{ novelId: string; chapterId: string }>;
}) {
  const { novelId, chapterId } = await params;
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
  if (!novel || !result) notFound();
  const { chapter, images } = result;
  const numbers = chapters.map((c) => c.number).sort((a, b) => a - b);
  const idx = numbers.indexOf(number);

  const reader = (
    <Reader
      novelId={novelId}
      chapterId={chapter.id}
      novelTitle={novel.title}
      chapterNumber={chapter.number}
      chapterTitle={chapter.title}
      text={chapter.translated_text ?? chapter.original_text ?? ""}
      isTranslated={chapter.is_translated}
      images={images}
      prevChapter={idx > 0 ? numbers[idx - 1] : null}
      nextChapter={idx >= 0 && idx < numbers.length - 1 ? numbers[idx + 1] : null}
    />
  );

  return novel.is_adult ? <AgeGate>{reader}</AgeGate> : reader;
}
