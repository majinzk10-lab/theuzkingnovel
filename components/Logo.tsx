import Image from "next/image";
import Link from "next/link";

/**
 * Logo TK NOVELS: emblema TK com coroa sobre livro aberto
 * (azul, vermelho e roxo) + nome TK NOVELS.
 */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      className="flex shrink-0 items-center gap-2.5"
      aria-label="TK NOVELS — início"
    >
      <Image
        src="/logo.png"
        alt="TK NOVELS"
        width={40}
        height={40}
        className="h-10 w-10 rounded-xl ring-1 ring-line"
        priority
      />
      {!compact && (
        <span className="font-serif text-lg font-bold leading-none tracking-wide">
          <span className="text-white">TK</span>{" "}
          <span className="text-accent">NOVELS</span>
        </span>
      )}
    </Link>
  );
}
