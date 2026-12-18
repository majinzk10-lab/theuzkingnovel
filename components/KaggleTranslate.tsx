"use client";

import { useRef, useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { Languages } from "lucide-react";
import { useToast } from "./Toasts";

/**
 * Tradução com a GPU do Kaggle do admin (dolphin3 no notebook dele).
 * Só aparece para o admin. O navegador dele traduz direto no
 * notebook (o túnel bloqueia o servidor) e cada capítulo volta
 * pela importação de traduções, com as mesmas travas de qualidade.
 * Começa com uma amostra de 1 capítulo para ele aprovar o jeito
 * antes de traduzir o resto (regra dele: amostra antes de gerar
 * em quantidade).
 */

const SYSTEM_PROMPT = [
  "Você é um tradutor profissional de novels para português brasileiro.",
  "Traduza o texto do usuário fielmente, sem resumir, sem censurar, sem suavizar palavrões nem conteúdo adulto, sem acrescentar explicações, comentários ou notas.",
  "Mantenha exatamente os mesmos parágrafos, na mesma ordem e quantidade: cada parágrafo do original vira um parágrafo traduzido, separados por uma linha em branco.",
  "Mantenha os nomes próprios como estão. Diálogos continuam diálogos, com a mesma pontuação de fala.",
  "Responda SOMENTE com a tradução, nada antes e nada depois.",
].join(" ");

interface PendingChapter {
  number: number;
  title: string | null;
  text: string;
}

function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function chunkParagraphs(paragraphs: string[], maxChars = 1400): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const p of paragraphs) {
    if (current.length > 0 && size + p.length > maxChars) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += p.length + 2;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function translateChunk(
  endpoint: string,
  model: string,
  chunk: string[],
  signal: AbortSignal,
): Promise<string> {
  // Content-Type text/plain evita a pré-verificação CORS do
  // navegador (o Ollama lê o corpo como JSON do mesmo jeito);
  // com application/json a chamada ao túnel falhava com
  // "Failed to fetch" em segundos (medido em 18/12/2026).
  let res: Response;
  try {
    res = await fetch(`${endpoint}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        model,
        // Em fluxo: os tokens chegam aos poucos e a conexão não
        // fica parada esperando — o túnel derrubava a chamada
        // longa sem fluxo (medido em 18/12/2026).
        stream: true,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: chunk.join("\n\n") },
        ],
        options: { temperature: 0.2, num_ctx: 8192, num_predict: 3000 },
      }),
      signal,
    });
  } catch {
    throw new Error(
      "Não consegui falar com o notebook. Confira se ele está ligado e se o endereço do texto em Ajustes é o da sessão atual, depois aperte de novo.",
    );
  }
  if (!res.ok || !res.body) {
    const json = await res.json().catch(() => ({}));
    throw new Error(
      json?.error ?? `O notebook respondeu ${res.status}. A célula do texto está rodando?`,
    );
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const part = JSON.parse(line) as { message?: { content?: string } };
        out += part.message?.content ?? "";
      } catch {
        // linha parcial: ignora e segue lendo
      }
    }
  }
  out = out.trim();
  if (!out) {
    throw new Error("O notebook respondeu vazio. Aperte de novo para tentar outra vez.");
  }
  return out;
}

async function translateChapter(
  endpoint: string,
  model: string,
  chapter: PendingChapter,
  signal: AbortSignal,
  onProgress: (msg: string) => void,
): Promise<{ number: number; title?: string; text: string }> {
  const paragraphs = splitParagraphs(chapter.text);
  const chunks = chunkParagraphs(paragraphs);
  const translatedChunks: string[] = [];
  for (const [i, chunk] of chunks.entries()) {
    onProgress(
      `Traduzindo capítulo ${chapter.number} na sua GPU… parte ${i + 1} de ${chunks.length}.`,
    );
    let out = await translateChunk(endpoint, model, chunk, signal);
    // Paridade de parágrafos: se o modelo juntou ou cortou
    // parágrafos, tenta uma vez de novo reforçando a regra.
    if (splitParagraphs(out).length < chunk.length) {
      out = await translateChunk(
        endpoint,
        model,
        chunk,
        signal,
      );
    }
    translatedChunks.push(out);
  }
  const text = translatedChunks.join("\n\n");
  let title: string | undefined;
  if (chapter.title?.trim()) {
    try {
      title = (
        await translateChunk(endpoint, model, [chapter.title.trim()], signal)
      ).split("\n")[0];
    } catch {
      title = undefined;
    }
  }
  return { number: chapter.number, title, text };
}

export function KaggleTranslate({ novelId }: { novelId: string }) {
  const toast = useToast();
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState("");
  const [sample, setSample] = useState<{
    chapter: PendingChapter;
    translated: { number: number; title?: string; text: string };
    endpoint: string;
    model: string;
    remaining: number;
  } | null>(null);
  const stopRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  async function token() {
    const supabase = getBrowserSupabase();
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async function fetchPending(after: number, limit: number) {
    const t = await token();
    if (!t) throw new Error("Sessão expirada. Entre de novo.");
    const res = await fetch(
      `/api/kaggle-translate?novelId=${novelId}&after=${after}&limit=${limit}`,
      { headers: { Authorization: `Bearer ${t}` } },
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "Falha ao buscar capítulos.");
    return json as {
      endpoint: string;
      model: string;
      remaining: number;
      chapters: PendingChapter[];
    };
  }

  async function importChapters(
    chapters: { number: number; title?: string; text: string }[],
  ) {
    const t = await token();
    if (!t) throw new Error("Sessão expirada. Entre de novo.");
    const res = await fetch("/api/import-translations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${t}`,
      },
      body: JSON.stringify({ novelId, chapters }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(json.rejected) && json.rejected[0]?.detail;
      throw new Error(detail ?? json.error ?? "A importação recusou o capítulo.");
    }
    return json;
  }

  async function makeSample() {
    setRunning(true);
    stopRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const data = await fetchPending(0, 1);
      if (data.chapters.length === 0) {
        setStatus("Não há capítulos sem tradução nesta obra. 🎉");
        return;
      }
      const chapter = data.chapters[0];
      const translated = await translateChapter(
        data.endpoint,
        data.model,
        chapter,
        controller.signal,
        setStatus,
      );
      setSample({
        chapter,
        translated,
        endpoint: data.endpoint,
        model: data.model,
        remaining: data.remaining,
      });
      setStatus(
        `Amostra pronta: capítulo ${chapter.number}. Confira o começo abaixo e aprove para traduzir o resto (${data.remaining} capítulo(s) sem tradução).`,
      );
    } catch (err) {
      if (!stopRef.current) {
        setStatus(err instanceof Error ? err.message : "Falha na amostra.");
      }
    } finally {
      setRunning(false);
    }
  }

  async function approveAndContinue() {
    if (!sample) return;
    setRunning(true);
    stopRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;
    let done = 0;
    let skipped = 0;
    try {
      await importChapters([sample.translated]);
      done += 1;
      setSample(null);
      let after = sample.chapter.number;
      while (!stopRef.current) {
        const data = await fetchPending(after, 3);
        if (data.chapters.length === 0) break;
        for (const chapter of data.chapters) {
          if (stopRef.current) break;
          after = chapter.number;
          try {
            const translated = await translateChapter(
              data.endpoint,
              data.model,
              chapter,
              controller.signal,
              setStatus,
            );
            await importChapters([translated]);
            done += 1;
            setStatus(
              `${done} capítulo(s) traduzido(s) na sua GPU e no ar. Restam ${Math.max(0, data.remaining - done)} sem tradução.`,
            );
          } catch (err) {
            if (stopRef.current) break;
            skipped += 1;
            setStatus(
              `Capítulo ${chapter.number} pulado (${err instanceof Error ? err.message : "erro"}). Continuando…`,
            );
          }
        }
      }
      setStatus(
        stopRef.current
          ? `Parado por você. ${done} capítulo(s) traduzido(s) nesta rodada${skipped ? `, ${skipped} pulado(s)` : ""}. Aperte de novo para continuar de onde parou.`
          : `Pronto! ${done} capítulo(s) traduzido(s) na sua GPU${skipped ? `, ${skipped} pulado(s) por erro` : ""}.`,
      );
      if (done > 0) toast("Tradução na sua GPU concluída.", "success");
    } catch (err) {
      if (!stopRef.current) {
        setStatus(err instanceof Error ? err.message : "Falha na tradução.");
      }
    } finally {
      setRunning(false);
    }
  }

  function stop() {
    stopRef.current = true;
    abortRef.current?.abort();
    setRunning(false);
    setStatus("Parando… o capítulo atual não será importado.");
  }

  return (
    <div className="mt-3 rounded-xl border border-line bg-surface2/40 p-3">
      <p className="text-sm font-bold">Traduzir com minha GPU (Kaggle)</p>
      <p className="mt-1 text-xs leading-relaxed text-dim">
        Sua IA do notebook (dolphin3) traduz os capítulos sem tradução,
        fiel ao original, sem resumir nem censurar. Começa com uma
        amostra de 1 capítulo para você aprovar. Deixe esta página
        aberta durante a tradução; o notebook precisa estar ligado.
      </p>
      {!running && !sample && (
        <button type="button" onClick={makeSample} className="btn-ghost mt-2 px-5">
          <Languages className="h-4 w-4" aria-hidden />
          Traduzir amostra (1 capítulo)
        </button>
      )}
      {running && (
        <button type="button" onClick={stop} className="btn-ghost mt-2 px-5">
          Parar tradução
        </button>
      )}
      {sample && !running && (
        <div className="mt-2 space-y-2">
          <p className="text-xs font-semibold">
            Amostra — capítulo {sample.chapter.number}
            {sample.translated.title ? ` · ${sample.translated.title}` : ""}
          </p>
          <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-line bg-base p-3 text-sm leading-relaxed">
            {sample.translated.text.slice(0, 1500)}
            {sample.translated.text.length > 1500 ? "…" : ""}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={approveAndContinue} className="btn-primary px-5">
              Aprovar e traduzir o resto
            </button>
            <button
              type="button"
              onClick={() => {
                setSample(null);
                setStatus("Amostra descartada. Nada foi importado.");
              }}
              className="btn-ghost px-5"
            >
              Descartar amostra
            </button>
          </div>
        </div>
      )}
      {status && <p className="mt-2 text-sm font-medium text-violet-200">{status}</p>}
    </div>
  );
}
