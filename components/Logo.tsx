import Link from "next/link";

/** Logo TKN: T azul, K vermelho, N roxo. */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-baseline gap-2 shrink-0" aria-label="TheuzKingNovel — início">
      <span className="text-2xl font-black tracking-tight leading-none">
        <span className="text-royal-blue">T</span>
        <span className="text-royal-red">K</span>
        <span className="text-royal-purple">N</span>
      </span>
      {!compact && (
        <span className="hidden sm:inline text-sm font-semibold text-white/90">
          TheuzKingNovel
        </span>
      )}
    </Link>
  );
}
