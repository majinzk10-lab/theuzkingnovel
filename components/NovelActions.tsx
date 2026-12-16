"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, Heart, Languages, Star } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";
import { type Provider } from "@/lib/providers";

/**
 * Ações da obra no visual aprovado: Começar/Continuar lendo (primário),
 * Favoritar com coração, avaliação em estrelas e painel de tradução de
 * borda roxa com "Gerar capa em segundo plano".
 */
export function NovelActions({
  novelId,
  firstChapter,
  totalChapters = 0,
  translatedCount = 0,
  ownerId = null,
  translationStatus = "approved",
}: {
  novelId: string;
  firstChapter: number | null;
  totalChapters?: number;
  translatedCount?: number;
  ownerId?: string | null;
  translationStatus?: string;
}) {
  const toast = useToast();
  const [userId, setUserId] = useState<string | null>(null);
  const [favorite, setFavorite] = useState(false);
  const [rating, setRating] = useState(0);
  const [translating, setTranslating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [continueChapter, setContinueChapter] = useState<number | null>(null);
  const [configuredProviders, setConfiguredProviders] = useState<Provider[]>([]);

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
        body: JSON.stringify({ novelId, provider: "nvidia", imageProvider: "nvidia" }),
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

  async function importTranslations(file: File) {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      toast("Entre na sua conta para importar traduções.", "error");
      return;
    }
    setImporting(true);
    try {
      const payload = JSON.parse(await file.text());
      const res = await fetch("/api/import-translations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({ ...payload, novelId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao importar as traduções.");
      const refused = (json.results ?? []).filter(
        (r: { status: string }) => r.status === "recusado" || r.status === "erro",
      );
      toast(
        refused.length
          ? `${json.published} capítulo(s) publicados; ${refused.length} recusados/erro (veja os detalhes no arquivo).`
          : `${json.published} capítulo(s) publicados com sucesso! 🎉`,
        refused.length ? "error" : "success",
      );
      if (json.published > 0) setTimeout(() => window.location.reload(), 1200);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao importar.", "error");
    } finally {
      setImporting(false);
    }
  }

  const readChapter = continueChapter ?? firstChapter;
  const hasNvidiaKey = configuredProviders.includes("nvidia");
  const hasTranslationKey =
    hasNvidiaKey || configuredProviders.includes("gemini");
  const pendingCount = Math.max(0, totalChapters - translatedCount);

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

      <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-4">
        <p className="flex items-center gap-2 text-sm font-bold">
          <Languages className="h-4 w-4 text-accent" aria-hidden />
          Tradução em segundo plano
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          {totalChapters > 0
            ? `${translatedCount} de ${totalChapters} capítulo(s) traduzidos para português. `
            : ""}
          A tradução usa suas chaves (NVIDIA e Gemma 4 grátis), fica salva
          no site e aparece para todo mundo. Aperte uma vez e pode navegar enquanto traduz.
        </p>
        {translationStatus !== "approved" ? (
          <p className="mt-2 text-sm font-medium text-amber-300">
            {translationStatus === "rejected"
              ? "A tradução automática desta obra não foi aprovada pelo admin. A leitura segue com o tradutor do navegador (botão dentro do capítulo)."
              : "A tradução automática desta obra aguarda aprovação do admin. Enquanto isso, leia com o tradutor do navegador (botão dentro do capítulo)."}
          </p>
        ) : pendingCount > 0 ? (
          <button
            onClick={translateAll}
            disabled={translating || !hasTranslationKey}
            className="btn-primary mt-3 px-5"
          >
            <Languages className="h-4 w-4" aria-hidden />
            {translating
              ? "Enfileirando…"
              : `Traduzir capítulos pendentes (${pendingCount})`}
          </button>
        ) : (
          totalChapters > 0 && (
            <p className="mt-2 text-sm font-medium text-emerald-300">
              Todos os capítulos de texto já estão traduzidos. 🎉
            </p>
          )
        )}
        {userId && ownerId === userId && translationStatus === "approved" && (
          <label className="btn-ghost mt-3 cursor-pointer px-5">
            <Languages className="h-4 w-4" aria-hidden />
            {importing ? "Importando…" : "Importar traduções prontas (arquivo)"}
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              disabled={importing}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void importTranslations(file);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {!hasTranslationKey && pendingCount > 0 && (
          <p className="mt-2 text-sm text-amber-300">
            Cadastre sua chave NVIDIA ou Gemini em{" "}
            <Link href="/traducao" className="font-semibold underline">
              Tradução (menu ⋮)
            </Link>{" "}
            para traduzir.
          </p>
        )}
      </div>
    </div>
  );
}
