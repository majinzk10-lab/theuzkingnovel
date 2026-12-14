import Link from "next/link";

/**
 * Logo do espaço aprovado: caixa arredondada escura com TKN colado
 * (T azul, K vermelho, N roxo) + TheuzKing branco serif e Novel azul.
 */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      className="flex shrink-0 items-center gap-2.5"
      aria-label="TheuzKingNovel — início"
    >
      <span className="flex items-center rounded-lg bg-[#171722] px-2 py-1.5 text-xl font-black leading-none tracking-tighter ring-1 ring-line">
        <span className="text-sky-400">T</span>
        <span className="text-red-500">K</span>
        <span className="text-violet-500">N</span>
      </span>
      {!compact && (
        <span className="font-serif text-lg font-bold leading-none">
          <span className="text-white">TheuzKing</span>
          <span className="text-accent">Novel</span>
        </span>
      )}
    </Link>
  );
}
