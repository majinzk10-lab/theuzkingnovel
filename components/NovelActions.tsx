"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, Heart, ImageIcon, Languages, Star } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";
import { PROVIDER_LABEL, type Provider } from "@/lib/providers";

/**
 * Ações da obra no visual aprovado: Começar/Continuar lendo (primário),
 * Favoritar com coração, avaliação em estrelas e painel de tradução de
 * borda roxa com "Gerar capa em segundo plano".
 */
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
  const [continueChapter, setContinueChapter] = useState<number | null>(null);
  const [configuredProviders, setConfiguredProviders] = useState<Provider[]>([]);
  const [provider, setProvider] = useState<Provider>("nvidia");
  const [imageProvider, setImageProvider] = useState<Provider>("nvidia");

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setUserId(userData.user.id);
      const [{ data: fav }, { data: rate }, { data: history }] = await Promise.all([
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
        supabase
          .from("reading_history")
          .select("chapters(number)")
          .eq("user_id", userData.user.id)
          .eq("novel_id", novelId)
          .maybeSingle(),
      ]);
      const { data: session } = await supabase.auth.getSession();
      if (session.session) {
        const res = await fetch("/api/credentials", {
          headers: { Authorization: `Bearer ${session.session.access_token}` },
        });
        if (res.ok) {
          const json = await res.json();
          const configured = (Object.keys(json.providers ?? {}) as Provider[]).filter(
            (p) => json.providers[p]?.configured,
          );
          setConfiguredProviders(configured);
          if (configured.length === 1) setProvider(configured[0]);
        }
      }
      setFavorite(Boolean(fav));
      setRating(rate?.score ?? 0);
      const chapter = history?.chapters as unknown as { number: number } | null;
      if (chapter?.number) setContinueChapter(chapter.number);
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
        body: JSON.stringify({ novelId, provider: effectiveProvider, imageProvider: effectiveImageProvider }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao enfileirar a tradução.");
      toast(
        json.queued > 0
          ? `Tradução em segundo plano: ${json.queued} capítulo(s) na fila. Pode navegar e ler enquanto isso.`
          : json.alreadyQueued > 0
            ? `Já está na fila: ${json.alreadyQueued} capítulo(s) aguardando as máquinas.`
            : "Nenhum capítulo pendente de tradução.",
        "success",
      );
      if (json.warning) toast(json.warning, "error");
      if (json.translatorWoken === false && json.translatorWakeReason) {
        toast(
          "Na fila, mas as máquinas não acordaram na hora — ele roda no próximo horário. " +
            `Motivo: ${json.translatorWakeReason}`,
          "error",
        );
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao traduzir.", "error");
    } finally {
      setTranslating(false);
    }
  }

  const readChapter = continueChapter ?? firstChapter;
  const effectiveProvider: Provider = configuredProviders.includes(provider)
    ? provider
    : (configuredProviders[0] ?? "nvidia");
  // Imagens: padrão FLUX (NVIDIA) quando há chave NVIDIA — inclusive +18.
  const effectiveImageProvider: Provider = configuredProviders.includes(imageProvider)
    ? imageProvider
    : configuredProviders.includes("nvidia")
      ? "nvidia"
      : (configuredProviders[0] ?? "nvidia");
  const imageLabel = (p: Provider) =>
    p === "nvidia" ? "FLUX (NVIDIA)" : "Imagem do Gemini";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        {readChapter !== null && (
          <Link href={`/ler/${novelId}/${readChapter}`} className="btn-primary px-5">
            <BookOpen className="h-4 w-4" aria-hidden />
            {continueChapter ? `Continuar no capítulo ${continueChapter}` : "Começar a ler"}
          </Link>
        )}
        <button
          onClick={toggleFavorite}
          aria-pressed={favorite}
          className="btn-ghost px-4"
        >
          <Heart
            className={`h-4 w-4 ${favorite ? "fill-red-500 text-red-500" : ""}`}
            aria-hidden
          />
          {favorite ? "Na estante" : "Favoritar"}
        </button>
        <div className="flex items-center gap-0.5" aria-label="Sua avaliação">
          {[1, 2, 3, 4, 5].map((stars) => (
            <button
              key={stars}
              onClick={() => rate(stars)}
              aria-label={`${stars} estrela(s)`}
              className="p-0.5"
            >
              <Star
                className={`h-6 w-6 ${
                  stars <= rating ? "fill-amber-400 text-amber-400" : "text-dim/50"
                }`}
                aria-hidden
              />
            </button>
          ))}
        </div>
      </div>


    </div>
  );
}
