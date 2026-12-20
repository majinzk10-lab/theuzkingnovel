"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BookOpen, Heart, ImagePlus, Languages, Star } from "lucide-react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";
import { KaggleTranslate } from "./KaggleTranslate";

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
  novelStatus = "ongoing",
  isImageWork = false,
}: {
  novelId: string;
  firstChapter: number | null;
  totalChapters?: number;
  translatedCount?: number;
  ownerId?: string | null;
  translationStatus?: string;
  novelStatus?: string;
  isImageWork?: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [rating, setRating] = useState(0);
  const [importing, setImporting] = useState(false);
  const [continueChapter, setContinueChapter] = useState<number | null>(null);
  const [imgProgress, setImgProgress] = useState<{
    total: number;
    withImages: number;
    skipped?: number;
    pending: number;
  } | null>(null);
  const [generatingImages, setGeneratingImages] = useState(false);
  const [imgStatus, setImgStatus] = useState("");
  const [confirmClearImages, setConfirmClearImages] = useState(false);
  const stopImagesRef = useRef(false);
  const [characters, setCharacters] = useState<
    { id: string; name: string; appearance: string }[]
  >([]);
  const [editingCharacter, setEditingCharacter] = useState<string | null>(null);
  const [characterDraft, setCharacterDraft] = useState("");
  const [regenChapter, setRegenChapter] = useState("");
  const [regenerating, setRegenerating] = useState(false);

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    (async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;
      setUserId(userData.user.id);
      const { data: profile } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", userData.user.id)
        .maybeSingle();
      setIsAdminUser(profile?.role === "admin");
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
    const { error } = await supabase
      .from("ratings")
      .upsert({ user_id: userId, novel_id: novelId, score: stars });
    if (error) {
      toast(
        "Não consegui salvar a avaliação. Se a obra é +18, confirme sua idade nela e tente de novo.",
        "error",
      );
      return;
    }
    setRating(stars);
    toast(`Avaliação salva: ${stars} estrela(s). Obrigado!`, "success");
    router.refresh();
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

  const canManage = Boolean(userId && (ownerId === userId || isAdminUser));

  useEffect(() => {
    if (!canManage || isImageWork || totalChapters === 0) return;
    (async () => {
      const supabase = getBrowserSupabase();
      const { data: session } = (await supabase?.auth.getSession()) ?? { data: null };
      if (!session?.session) return;
      const res = await fetch(`/api/generate-images?novelId=${novelId}`, {
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.progress) setImgProgress(json.progress);
      const charsRes = await fetch(`/api/generate-images/characters?novelId=${novelId}`, {
        headers: { Authorization: `Bearer ${session.session.access_token}` },
      });
      const charsJson = await charsRes.json().catch(() => ({}));
      if (charsRes.ok && Array.isArray(charsJson.characters)) {
        setCharacters(charsJson.characters);
      }
    })();
  }, [canManage, isImageWork, totalChapters, novelId]);

  async function saveCharacterAppearance(name: string) {
    const supabase = getBrowserSupabase();
    const { data: session } = (await supabase?.auth.getSession()) ?? { data: null };
    if (!session?.session) return;
    const res = await fetch("/api/generate-images/characters", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.session.access_token}`,
      },
      body: JSON.stringify({ novelId, name, appearance: characterDraft }),
    });
    if (!res.ok) {
      toast("Não consegui salvar a aparência. Tente de novo.", "error");
      return;
    }
    setCharacters((prev) =>
      prev.map((c) => (c.name === name ? { ...c, appearance: characterDraft } : c)),
    );
    setEditingCharacter(null);
    toast(`Aparência de ${name} salva. As próximas imagens usam essa descrição.`, "success");
  }

  /**
   * Gera as cenas direto no notebook Kaggle do admin (o túnel
   * aceita o aparelho dele, não o servidor) e manda cada imagem
   * para o site guardar. Devolve quantas imagens entraram.
   */
  async function generateViaKaggle(
    kaggleDirect: {
      endpoint: string;
      chapterId: string;
      scenes: { paragraphIndex: number; prompt: string; seed: number | null }[];
    },
    token: string,
    chapterNumber: number | null,
  ): Promise<number> {
    let stored = 0;
    for (const [index, scene] of kaggleDirect.scenes.entries()) {
      if (stopImagesRef.current) break;
      setImgStatus(
        `Gerando na sua GPU do Kaggle… capítulo ${chapterNumber ?? "—"}, imagem ${index + 1} de ${kaggleDirect.scenes.length} (pode levar ~1 min cada).`,
      );
      let genRes: Response;
      try {
        genRes = await fetch(`${kaggleDirect.endpoint}/generate`, {
          method: "POST",
          // text/plain evita o preflight CORS, que alguns túneis
          // (Pinggy) interceptam; o servidor lê o JSON do corpo.
          headers: { "Content-Type": "text/plain" },
          body: JSON.stringify({
            prompt: scene.prompt,
            negative_prompt:
              "lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, normal quality, jpeg artifacts, signature, watermark, username, blurry, photorealistic, realistic, 3d, photo",
            width: 832,
            height: 1216,
            steps: 30,
            guidance: 6,
            ...(scene.seed != null ? { seed: scene.seed } : {}),
          }),
        });
      } catch {
        throw new Error(
          "Não consegui falar com o notebook do Kaggle. Confira se ele está ligado, se a célula do gerador está rodando com a célula F nova e se o endereço em Ajustes é o da sessão atual. Nada foi enviado para a fila.",
        );
      }
      const genJson = await genRes.json().catch(() => ({}));
      if (!genRes.ok || !genJson.image) {
        throw new Error(
          `O gerador do notebook recusou a imagem (${genRes.status})${genJson.error ? `: ${genJson.error}` : ""}. Tente de novo.`,
        );
      }
      const storeRes = await fetch("/api/generate-images/kaggle-store", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          novelId,
          chapterId: kaggleDirect.chapterId,
          paragraphIndex: scene.paragraphIndex,
          prompt: scene.prompt,
          image: genJson.image,
        }),
      });
      const storeJson = await storeRes.json().catch(() => ({}));
      if (!storeRes.ok) {
        throw new Error(storeJson.error ?? "Falha ao guardar a imagem gerada.");
      }
      stored++;
    }
    return stored;
  }

  async function generateSceneImages() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      toast("Entre na sua conta para gerar as imagens.", "error");
      return;
    }
    stopImagesRef.current = false;
    setGeneratingImages(true);
    setImgStatus("Escolhendo as cenas importantes…");
    try {
      // Pré-leitura da obra: monta as fichas de aparência dos
      // personagens lendo os capítulos antes de gerar (retoma de
      // onde parou; capítulos novos entram na próxima rodada).
      const prescanKey = `tkn-prescan-${novelId}`;
      let fromChapter = Math.max(1, Number(localStorage.getItem(prescanKey) ?? 0) + 1);
      for (;;) {
        if (stopImagesRef.current) break;
        const preRes = await fetch("/api/generate-images/prescan", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.session.access_token}`,
          },
          body: JSON.stringify({ novelId, fromChapter }),
        });
        const preJson = await preRes.json().catch(() => ({}));
        if (!preRes.ok) break; // pré-leitura é reforço: sem ela, a geração aprende no caminho
        localStorage.setItem(prescanKey, String(preJson.scannedTo ?? fromChapter));
        setImgStatus(
          `Pré-lendo a obra para conhecer os personagens… capítulo ${preJson.scannedTo} de ${preJson.total} (${preJson.charactersTotal ?? 0} personagem(ns) salvos).`,
        );
        if (preJson.done) break;
        fromChapter = (preJson.scannedTo ?? fromChapter) + 1;
      }
      if (stopImagesRef.current) {
        setImgStatus("Pausado. Aperte o botão de novo para continuar de onde parou.");
        setGeneratingImages(false);
        return;
      }
      setImgStatus("Escolhendo as cenas importantes…");
      let lastProgressKey = "";
      let stalledRounds = 0;
      for (;;) {
        if (stopImagesRef.current) {
          setImgStatus("Pausado. Aperte o botão de novo para continuar de onde parou.");
          break;
        }
        const res = await fetch("/api/generate-images", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.session.access_token}`,
          },
          body: JSON.stringify({ novelId }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? "Falha ao gerar as imagens.");
        if (json.progress) setImgProgress(json.progress);
        if (json.kaggleDirect) {
          await generateViaKaggle(
            json.kaggleDirect,
            session.session.access_token,
            json.chapterNumber ?? null,
          );
          lastProgressKey = "";
          stalledRounds = 0;
          continue;
        }
        if (json.done) {
          setImgStatus("");
          toast("Imagens das cenas prontas em todos os capítulos! 🎉", "success");
          router.refresh();
          break;
        }
        const progressKey = `${json.progress?.withImages ?? 0}|${json.pendingJobs ?? 0}|${json.submitted ?? 0}|${json.generated ?? 0}`;
        if (progressKey === lastProgressKey) {
          stalledRounds++;
          if (stalledRounds >= 20) {
            setImgStatus(
              "A fila não avançou nas últimas rodadas. Aperte o botão de novo em alguns minutos para continuar.",
            );
            break;
          }
        } else {
          stalledRounds = 0;
          lastProgressKey = progressKey;
        }
        if (json.provider === "kaggle") {
          setImgStatus(
            `Gerando na sua GPU do Kaggle… capítulo ${json.chapterNumber ?? "—"} pronto, continuando sem fila.`,
          );
        } else if (json.pendingJobs > 0) {
          const waitMin = Math.max(1, Math.round((json.waitEstimateSeconds ?? 0) / 60));
          setImgStatus(
            `${json.pendingJobs} imagem(ns) na fila do gerador anime… espera estimada ~${waitMin} min. Pode fechar e voltar depois: os pedidos continuam na fila.`,
          );
          await new Promise((r) => setTimeout(r, 20_000));
        } else if (json.submitted > 0) {
          setImgStatus(
            `Capítulo ${json.chapterNumber ?? "—"}: pedidos enviados à fila do gerador anime. Aguardando…`,
          );
          await new Promise((r) => setTimeout(r, 10_000));
        } else if (json.sceneError) {
          setImgStatus("A IA de cenas falhou nesta rodada e vai tentar de novo…");
          await new Promise((r) => setTimeout(r, 15_000));
        } else {
          setImgStatus(
            `${json.generated ?? 0} imagem(ns) pronta(s) nesta rodada. Continuando…`,
          );
        }
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao gerar as imagens.", "error");
      setImgStatus("");
    } finally {
      setGeneratingImages(false);
    }
  }

  async function regenerateChapterImages() {
    const number = Number(regenChapter);
    if (!Number.isInteger(number) || number < 1) {
      toast("Digite o número do capítulo para refazer as imagens.", "error");
      return;
    }
    const supabase = getBrowserSupabase();
    const { data: session } = (await supabase?.auth.getSession()) ?? { data: null };
    if (!session?.session) return;
    setRegenerating(true);
    setImgStatus(`Refazendo as imagens do capítulo ${number}…`);
    try {
      // Primeira chamada apaga as imagens e envia os pedidos novos à
      // fila do gerador anime; as seguintes recolhem as imagens
      // prontas até ESTE capítulo completar as 2 (watchChapter).
      let mode: "regen" | "watch" = "regen";
      let retries = 0;
      let completed = false;
      for (let round = 0; round < 120; round++) {
        const res = await fetch("/api/generate-images", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.session.access_token}`,
          },
          body: JSON.stringify(
            mode === "regen"
              ? { novelId, regenerateChapter: number }
              : { novelId, watchChapter: number },
          ),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error ?? "Falha ao refazer as imagens.");
        if (json.progress) setImgProgress(json.progress);
        if (json.kaggleDirect) {
          const stored = await generateViaKaggle(
            json.kaggleDirect,
            session.session.access_token,
            number,
          );
          if (stored >= 2) {
            completed = true;
            break;
          }
          mode = "watch";
          continue;
        }
        mode = "watch";
        const mine =
          json.watchChapterImages ??
          (json.chapterNumber === number ? json.chapterImages : null);
        if (mine != null && mine >= 2) {
          completed = true;
          break;
        }
        if ((json.pendingJobs ?? 0) === 0 && (json.submitted ?? 0) === 0) {
          // Pedidos se perderam (fila expirou): reenvia uma vez.
          if (retries < 1) {
            retries++;
            mode = "regen";
            continue;
          }
          break;
        }
        const waitMin = Math.max(1, Math.round((json.waitEstimateSeconds ?? 0) / 60));
        setImgStatus(
          `Capítulo ${number} na fila do gerador anime… espera estimada ~${waitMin} min. Pode fechar e voltar depois.`,
        );
        await new Promise((r) => setTimeout(r, 20_000));
      }
      setImgStatus("");
      if (completed) {
        toast(`Imagens do capítulo ${number} refeitas! 🎉`, "success");
      } else {
        toast(
          `As imagens do capítulo ${number} continuam na fila. Aperte "Gerar imagens das cenas" em alguns minutos para recolher.`,
          "error",
        );
      }
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao refazer as imagens.", "error");
      setImgStatus("");
    } finally {
      setRegenerating(false);
    }
  }

  const readChapter = continueChapter ?? firstChapter;
  const pendingCount = Math.max(0, totalChapters - translatedCount);
  // Respeita a versão de leitura escolhida (traduzido/original).
  const [readSuffix, setReadSuffix] = useState("");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("tkn-reading-version");
      if (saved === "original") {
        setReadSuffix("?v=original");
      } else if (saved === "navegador") {
        setReadSuffix("?v=navegador");
      }
    } catch {
      /* ignora */
    }
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        {readChapter !== null && (
          <Link href={`/ler/${novelId}/${readChapter}${readSuffix}`} className="btn-primary px-5">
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

      {novelStatus === "completed" && isImageWork ? (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4">
          <p className="text-sm font-bold text-emerald-300">
            Obra completa 🎉 Todos os {totalChapters} capítulos estão no ar.
          </p>
        </div>
      ) : (
      <div className="rounded-2xl border border-violet-500/40 bg-violet-500/10 p-4">
        <p className="flex items-center gap-2 text-sm font-bold">
          <Languages className="h-4 w-4 text-accent" aria-hidden />
          Tradução
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          {totalChapters > 0
            ? `${translatedCount} de ${totalChapters} capítulo(s) traduzidos para português. `
            : ""}
          A tradução é feita pelo Muse, depois da aprovação do admin. Os
          capítulos traduzidos ganham imagens das cenas importantes em
          anime colorido, geradas pelo gerador anime gratuito do site.
          Capítulo ainda no original dá para ler com o
          tradutor do navegador (botão dentro do capítulo).
        </p>
        {translationStatus !== "approved" ? (
          <p className="mt-2 text-sm font-medium text-amber-300">
            {translationStatus === "rejected"
              ? "A tradução desta obra não foi aprovada pelo admin. A leitura segue com o tradutor do navegador."
              : "A tradução desta obra aguarda aprovação do admin."}
          </p>
        ) : pendingCount > 0 ? (
          <p className="mt-2 text-sm font-medium text-violet-200">
            Tradução aprovada: os capítulos traduzidos pelo Muse são
            publicados aqui. Se algum capítulo ficar no original, dá para
            ler com o tradutor do navegador.
          </p>
        ) : (
          totalChapters > 0 && (
            <p className="mt-2 text-sm font-medium text-emerald-300">
              Todos os capítulos de texto já estão traduzidos. 🎉
            </p>
          )
        )}
        {isAdminUser && !isImageWork && totalChapters > translatedCount && (
          <KaggleTranslate novelId={novelId} />
        )}
        {canManage && !isImageWork && totalChapters > 0 && (
          <div className="mt-3">
            <p className="text-sm text-dim">
              {imgProgress
                ? `Imagens das cenas: ${imgProgress.withImages} de ${
                    imgProgress.total - (imgProgress.skipped ?? 0)
                  } capítulo(s) com imagens (traduzidos e originais)${
                    (imgProgress.skipped ?? 0) > 0
                      ? ` — ${imgProgress.skipped} capítulo(s) sem cenas para ilustrar`
                      : ""
                  }.`
                : "Imagens das cenas: aperte o botão para gerar as imagens anime das cenas importantes de cada capítulo."}
            </p>
            {imgProgress && imgProgress.pending === 0 ? null : !generatingImages ? (
              <button
                type="button"
                onClick={generateSceneImages}
                className="btn-ghost mt-2 px-5"
              >
                <ImagePlus className="h-4 w-4" aria-hidden />
                Gerar imagens das cenas (grátis)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  stopImagesRef.current = true;
                }}
                className="btn-ghost mt-2 px-5"
              >
                Parar geração
              </button>
            )}
            <p className="mt-1.5 text-xs leading-relaxed text-dim">
              Gera imagens anime das cenas importantes de cada capítulo
              (3 por capítulo: as cenas mais importantes e bonitas, fiéis
              ao texto, com a apresentação dos personagens principais;
              valem para a leitura traduzida e a original).
              Antes de gerar, a pré-leitura monta a aparência de cada
              personagem com as descrições da obra toda. No login do
              admin com o notebook Kaggle conectado (em Ajustes), as
              imagens geram na GPU dele, sem fila — durante a geração a
              tela fica acesa, então deixe o aparelho na tomada. Sem o
              notebook, vai para a fila do gerador anime gratuito: pode
              fechar e voltar depois, os pedidos continuam na fila e o
              botão recolhe as imagens prontas.
            </p>
            {imgStatus && (
              <p className="mt-1.5 text-sm font-medium text-violet-200">{imgStatus}</p>
            )}
            <button
              type="button"
              onClick={() => {
                if (!confirmClearImages) {
                  setConfirmClearImages(true);
                  setImgStatus(
                    "Apagar TODAS as imagens das cenas desta obra? Os capítulos ficam só com o texto. As aparências salvas dos personagens são mantidas. Aperte o botão de novo para confirmar.",
                  );
                  return;
                }
                setConfirmClearImages(false);
                void (async () => {
                  const supabase = getBrowserSupabase();
                  if (!supabase) return;
                  const { data: session } = await supabase.auth.getSession();
                  if (!session.session) return;
                  setImgStatus("Apagando as imagens das cenas…");
                  const res = await fetch("/api/generate-images/clear", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${session.session.access_token}`,
                    },
                    body: JSON.stringify({ novelId }),
                  });
                  const json = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    toast(json.error ?? "Falha ao apagar as imagens.", "error");
                    setImgStatus("");
                    return;
                  }
                  toast(`Imagens apagadas: ${json.removedImages ?? 0}.`, "success");
                  setImgStatus("");
                  setImgProgress(null);
                  router.refresh();
                })();
              }}
              className="btn-ghost mt-1 text-sm text-red-300"
            >
              {confirmClearImages
                ? "Confirmar: apagar todas as imagens"
                : "Apagar imagens das cenas desta obra"}
            </button>
            {confirmClearImages && (
              <button
                type="button"
                onClick={() => {
                  setConfirmClearImages(false);
                  setImgStatus("");
                }}
                className="btn-ghost mt-1 text-sm"
              >
                Cancelar
              </button>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="number"
                min={1}
                value={regenChapter}
                onChange={(e) => setRegenChapter(e.target.value)}
                placeholder="Nº do capítulo"
                className="w-32 rounded-full bg-black/30 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                disabled={regenerating || generatingImages}
                onClick={regenerateChapterImages}
                className="btn-ghost px-4 disabled:opacity-50"
              >
                {regenerating ? "Refazendo…" : "Refazer imagens do capítulo"}
              </button>
              <button
                type="button"
                onClick={() => {
                  void (async () => {
                    const supabase = getBrowserSupabase();
                    if (!supabase) return;
                    const { data: session } = await supabase.auth.getSession();
                    if (!session.session) return;
                    const chapter = Number(regenChapter) || 1;
                    setImgStatus(`Testando a escolha de cenas do capítulo ${chapter}…`);
                    const res = await fetch("/api/generate-images", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${session.session.access_token}`,
                      },
                      body: JSON.stringify({ novelId, debugChapter: chapter }),
                    });
                    const json = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      setImgStatus(json.error ?? "Falha no teste de cenas.");
                      return;
                    }
                    const d = json.debug ?? {};
                    const first = d.scenes?.[0];
                    setImgStatus(
                      `Teste capítulo ${d.chapterNumber}: ${d.paragraphs} parágrafos, ${d.scenes?.length ?? 0} cena(s) escolhida(s)` +
                        (first ? ` — "${String(first.prompt).slice(0, 140)}"` : "") +
                        (d.error ? ` Erro: ${String(d.error).slice(0, 160)}` : ""),
                    );
                  })();
                }}
                className="btn-ghost px-4"
              >
                Testar escolha de cenas
              </button>
            </div>
            {characters.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium text-violet-200">
                  Aparência salva dos personagens ({characters.length})
                </summary>
                <p className="mt-1 text-xs leading-relaxed text-dim">
                  A IA reutiliza estas descrições em todas as imagens da
                  obra, para o personagem não mudar de visual. Toque em
                  "Editar" para corrigir uma descrição.
                </p>
                <ul className="mt-2 space-y-2">
                  {characters.map((c) => (
                    <li key={c.id} className="rounded-xl bg-white/5 p-2.5">
                      <p className="text-sm font-semibold">{c.name}</p>
                      {editingCharacter === c.name ? (
                        <>
                          <textarea
                            value={characterDraft}
                            onChange={(e) => setCharacterDraft(e.target.value)}
                            rows={3}
                            className="mt-1 w-full rounded-lg bg-black/30 p-2 text-sm"
                          />
                          <div className="mt-1.5 flex gap-2">
                            <button
                              type="button"
                              onClick={() => saveCharacterAppearance(c.name)}
                              className="rounded-full bg-violet-600 px-3 py-1 text-xs font-semibold text-white"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCharacter(null)}
                              className="rounded-full border border-white/20 px-3 py-1 text-xs"
                            >
                              Cancelar
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="text-xs leading-relaxed text-dim">{c.appearance}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCharacter(c.name);
                              setCharacterDraft(c.appearance);
                            }}
                            className="mt-1 text-xs font-medium text-violet-300 underline-offset-4 hover:underline"
                          >
                            Editar aparência
                          </button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
        {userId && ownerId === userId && translationStatus === "approved" && pendingCount > 0 && (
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
      </div>
      )}
      {userId && (ownerId === userId || isAdminUser) && !confirmingDelete && (
        <button
          type="button"
          onClick={() => setConfirmingDelete(true)}
          className="mt-3 text-sm font-medium text-red-400 underline-offset-4 hover:underline"
        >
          Excluir esta obra
        </button>
      )}
      {confirmingDelete && (
        <div className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3">
          <p className="text-sm text-red-200">
            Excluir esta obra de vez? Capítulos, imagens e comentários somem
            junto. Não dá para desfazer.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  const supabase = getBrowserSupabase();
                  const { data: sessionData } = (await supabase?.auth.getSession()) ?? { data: null };
                  const res = await fetch(`/api/novels/${novelId}`, {
                    method: "DELETE",
                    headers: sessionData?.session
                      ? { Authorization: `Bearer ${sessionData.session.access_token}` }
                      : undefined,
                  });
                  if (!res.ok) throw new Error("delete failed");
                  toast("Obra excluída.");
                  router.push("/");
                  router.refresh();
                } catch {
                  toast("Não consegui excluir a obra agora. Tente de novo.");
                  setDeleting(false);
                }
              }}
              className="rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {deleting ? "Excluindo…" : "Excluir de vez"}
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmingDelete(false)}
              className="rounded-full border border-white/20 px-4 py-1.5 text-sm font-medium disabled:opacity-50"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
