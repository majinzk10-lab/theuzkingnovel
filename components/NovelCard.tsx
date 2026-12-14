import Link from "next/link";
import type { Novel } from "@/lib/types";

/** Card compacto de novel; capa +18 borrada com selo. */
export function NovelCard({ novel }: { novel: Novel }) {
  return (
    <Link
      href={`/obra/${novel.id}`}
      className="group block rounded-xl bg-graphite-800 border border-white/5 overflow-hidden hover:border-royal-purple/50 transition-colors"
    >
      <div className="relative aspect-[3/4] bg-graphite-700 overflow-hidden">
        {novel.cover_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={novel.cover_url}
            alt={`Capa de ${novel.title}`}
            loading="lazy"
            className={`h-full w-full object-cover ${novel.is_adult ? "blur-md scale-110" : ""}`}
          />
        ) : (
          <div className="h-full w-full flex items-center justify-center p-3 text-center text-sm font-bold text-white/70 bg-gradient-to-br from-royal-blue/30 via-graphite-800 to-royal-purple/30">
            {novel.title}
          </div>
        )}
        {novel.is_adult && (
          <span className="absolute top-2 right-2 rounded bg-royal-red px-1.5 py-0.5 text-[10px] font-black text-white">
            +18
          </span>
        )}
      </div>
      <div className="p-2.5">
        <h3 className="text-sm font-semibold leading-snug line-clamp-2">{novel.title}</h3>
        {novel.author && (
          <p className="mt-0.5 text-xs text-white/50 truncate">{novel.author}</p>
        )}
        {novel.genres?.length > 0 && (
          <p className="mt-1 text-[11px] text-royal-purple truncate">
            {novel.genres.slice(0, 3).join(" · ")}
          </p>
        )}
      </div>
    </Link>
  );
}
