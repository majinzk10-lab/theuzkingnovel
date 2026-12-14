"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

/** Favoritar, avaliar e traduzir a obra (em segundo plano). */
export function NovelActions({
  novelId,
  firstChapter,
}: {
  novelId: string;
  firstChapter: number | null;
}) {
  const toast = useToast();
  const [userId, setUserId] = useState<string | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [rating, setRating] = useState(0);
  const [translating, setTranslating] = useState(false);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setUserId(userData.user.id);
      const [{ data: fav }, { data: rate }] = await Promise.all([
        supabase
          .from("favorites")
          .select("novel_id")
          .eq("user_id", userData.user.id)
          .eq("novel_id", novelId)
          .maybeSingle(),
        supabase
          .from("ratings")
          .select("score")
          .eq("user_id", userData.user.id)
          .eq("novel_id", novelId)
          .maybeSingle(),
      ]);
      setFavorite(Boolean(fav));
      setRating(rate?.score ?? 0);
    })();
  }, [novelId]);

  async function toggleFavorite() {
    const supabase = getBrowserSupabase();
    if (!supabase || !userId) {
      toast("Entre na sua conta para favoritar.", "error");
      return;
    }
    if (favorite) {
      await supabase.from("favorites").delete().eq("user_id", userId).eq("novel_id", novelId);
      setFavorite(false);
    } else {
      await supabase.from("favorites").insert({ user_id: userId, novel_id: novelId });
      setFavorite(true);
      toast("Adicionado à sua estante.", "success");
    }
  }

  async function rate(stars: number) {
    const supabase = getBrowserSupabase();
    if (!supabase || !userId) {
      toast("Entre na sua conta para avaliar.", "error");
      return;
    }
    await supabase
      .from("ratings")
      .upsert({ user_id: userId, novel_id: novelId, score: stars });
    setRating(stars);
  }

  async function translateAll() {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      toast("Site ainda sem Supabase configurado.", "error");
      return;
    }
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      toast("Entre na sua conta e cadastre sua chave NVIDIA para traduzir.", "error");
      return;
    }
    setTranslating(true);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({ novelId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao enfileirar a tradução.");
      toast(
        json.queued > 0
          ? `Tradução em segundo plano: ${json.queued} capítulo(s) na fila. Pode navegar e ler enquanto isso.`
          : json.alreadyQueued > 0
            ? `Já está na fila: ${json.alreadyQueued} capítulo(s) aguardando o tradutor.`
            : "Nenhum capítulo pendente de tradução.",
        "success",
      );
      if (json.warning) toast(json.warning, "error");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao traduzir.", "error");
    } finally {
      setTranslating(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {firstChapter !== null && (
        <Link
          href={`/ler/${novelId}/${firstChapter}`}
          className="rounded-full bg-white px-5 py-2.5 font-semibold text-black"
        >
          Começar a ler
        </Link>
      )}
      <button
        onClick={toggleFavorite}
        className="rounded-full border border-white/25 px-4 py-2.5 font-semibold"
      >
        {favorite ? "★ Na estante" : "☆ Favoritar"}
      </button>
      <button
        onClick={translateAll}
        disabled={translating}
        className="rounded-full bg-royal-purple px-4 py-2.5 font-semibold disabled:opacity-50"
      >
        {translating ? "Enfileirando…" : "Traduzir tudo em segundo plano"}
      </button>
      <div className="flex items-center gap-1" aria-label="Sua avaliação">
        {[1, 2, 3, 4, 5].map((stars) => (
          <button
            key={stars}
            onClick={() => rate(stars)}
            aria-label={`${stars} estrela(s)`}
            className={`text-xl ${stars <= rating ? "text-amber-400" : "text-white/30"}`}
          >
            ★
          </button>
        ))}
      </div>
    </div>
  );
}
