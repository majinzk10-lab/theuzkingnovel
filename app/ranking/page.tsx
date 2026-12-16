import { Crown, Medal, Trophy } from "lucide-react";
import { getReadSupabase } from "@/lib/supabase/server";
import { levelForXp, levelTitle } from "@/lib/xp";

export const dynamic = "force-dynamic";

interface RankRow {
  user_id: string;
  username: string;
  avatar_url: string | null;
  chapters_read: number;
  xp: number;
}

async function loadRanking(): Promise<RankRow[]> {
  const supabase = getReadSupabase();
  if (!supabase) return [];
  const { data } = await supabase.rpc("reader_ranking", { p_limit: 10 });
  return (data ?? []) as RankRow[];
}

function Avatar({ row, size }: { row: RankRow; size: string }) {
  return row.avatar_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={row.avatar_url} alt={row.username} className={`${size} rounded-full object-cover ring-2 ring-primary/50`} />
  ) : (
    <span className={`${size} flex items-center justify-center rounded-full bg-primary font-black text-white`}>
      {row.username.slice(0, 1).toUpperCase()}
    </span>
  );
}

export default async function RankingPage() {
  const ranking = await loadRanking();
  const top3 = ranking.slice(0, 3);
  const rest = ranking.slice(3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean) as RankRow[];
  const podiumStyles: Record<number, { ring: string; icon: typeof Crown; label: string }> = {
    1: { ring: "ring-amber-300", icon: Crown, label: "1º lugar" },
    2: { ring: "ring-slate-300", icon: Medal, label: "2º lugar" },
    3: { ring: "ring-amber-600", icon: Medal, label: "3º lugar" },
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Trophy className="h-7 w-7 text-amber-300" aria-hidden />
        <h1 className="page-title">Ranking de leitores</h1>
      </div>
      <p className="text-sm leading-relaxed text-dim">
        Quem mais lê no TK NOVELS: cada capítulo lido vale 10 XP e sobe o
        nível do leitor.
      </p>

      {ranking.length === 0 ? (
        <section className="panel p-4">
          <p className="text-sm text-dim">
            Ninguém pontuou ainda. Leia um capítulo até a metade para ganhar
            seus primeiros 10 XP e aparecer aqui!
          </p>
        </section>
      ) : (
        <>
          <section aria-label="Top 3 leitores" className="panel p-4">
            <h2 className="section-title">Top 3 maiores leitores</h2>
            <div className="mt-5 flex items-end justify-center gap-3 sm:gap-6">
              {podiumOrder.map((row) => {
                const place = top3.indexOf(row) + 1;
                const style = podiumStyles[place];
                const Icon = style.icon;
                const level = levelForXp(row.xp);
                return (
                  <div key={row.user_id} className="flex w-24 flex-col items-center text-center sm:w-32">
                    <Icon className={`mb-1 h-6 w-6 ${place === 1 ? "text-amber-300" : "text-dim"}`} aria-hidden />
                    <div className={`rounded-full ring-4 ${style.ring}`}>
                      <Avatar row={row} size={place === 1 ? "h-20 w-20 text-2xl" : "h-16 w-16 text-xl"} />
                    </div>
                    <p className="mt-2 w-full truncate font-bold">{row.username}</p>
                    <p className="text-xs text-dim">{style.label}</p>
                    <p className="text-sm font-semibold text-amber-300">{row.xp} XP</p>
                    <p className="text-xs text-dim">
                      {row.chapters_read} capítulo(s) · Nv. {level}
                    </p>
                    <div className={`mt-2 w-full rounded-t-xl bg-gradient-to-b from-primary/70 to-primary/20 ${place === 1 ? "h-16" : place === 2 ? "h-10" : "h-7"}`} />
                  </div>
                );
              })}
            </div>
          </section>

          {rest.length > 0 && (
            <section aria-label="Demais leitores" className="panel p-4">
              <h2 className="section-title">Logo atrás</h2>
              <ul className="mt-3 space-y-2">
                {rest.map((row, i) => {
                  const level = levelForXp(row.xp);
                  return (
                    <li key={row.user_id} className="flex items-center gap-3 rounded-xl border border-line bg-surface2 px-3 py-2 text-sm">
                      <span className="w-6 text-center font-bold text-dim">{i + 4}º</span>
                      <Avatar row={row} size="h-9 w-9 text-sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{row.username}</span>
                        <span className="block text-xs text-dim">
                          Nível {level} · {levelTitle(level)}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block font-semibold text-amber-300">{row.xp} XP</span>
                        <span className="block text-xs text-dim">{row.chapters_read} capítulo(s)</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
