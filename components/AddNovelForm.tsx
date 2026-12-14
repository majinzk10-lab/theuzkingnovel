"use client";

import { useState } from "react";
import { parseEpub, type EpubImportResult } from "@/lib/epub";
import { splitTxtIntoChapters, type TxtImportResult } from "@/lib/txt-import";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { GENRES } from "@/lib/types";
import { useToast } from "./Toasts";

interface Parsed {
  title?: string;
  author?: string;
  synopsis?: string;
  language?: string;
  coverDataUrl?: string;
  chapters: { number: number; title: string; text: string }[];
  format: "epub" | "txt";
}

/** Adicionar novel via EPUB de texto ou .txt, com prévia e declaração de direitos. */
export function AddNovelForm() {
  const toast = useToast();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [genres, setGenres] = useState<string[]>([]);
  const [isAdult, setIsAdult] = useState(false);
  const [rightsType, setRightsType] = useState("");
  const [rightsDeclaration, setRightsDeclaration] = useState("");
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    setBusy(true);
    try {
      if (/\.epub$/i.test(file.name)) {
        const result: EpubImportResult = await parseEpub(file);
        setParsed({ ...result, format: "epub" });
        setTitle(result.title ?? "");
        setAuthor(result.author ?? "");
        setSynopsis(result.synopsis ?? "");
        toast(`EPUB lido: ${result.chapters.length} capítulo(s) em texto.`, "success");
      } else if (/\.txt$/i.test(file.name)) {
        const result: TxtImportResult = splitTxtIntoChapters(await file.text());
        if (result.chapters.length === 0) throw new Error("Nenhum capítulo encontrado no .txt.");
        setParsed({ ...result, format: "txt" });
        setTitle(result.title ?? file.name.replace(/\.txt$/i, ""));
        setAuthor(result.author ?? "");
        toast(`Arquivo lido: ${result.chapters.length} capítulo(s) detectado(s).`, "success");
      } else {
        throw new Error("Envie um arquivo .epub (novel em texto) ou .txt.");
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "Falha ao ler o arquivo.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) {
      toast("Escolha primeiro o arquivo EPUB ou .txt.", "error");
      return;
    }
    const supabase = getBrowserSupabase();
    if (!supabase) {
      toast("Site ainda sem Supabase configurado.", "error");
      return;
    }
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      toast("Entre na sua conta para adicionar uma novel.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({
          title,
          author,
          synopsis,
          genres: isAdult && !genres.includes("+18") ? [...genres, "+18"] : genres,
          originalLanguage: parsed.language,
          isAdult,
          rightsType,
          rightsDeclaration,
          sourceFormat: parsed.format,
          chapters: parsed.chapters,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao importar.");
      toast(`Obra publicada com ${json.chapters} capítulo(s).`, "success");
      window.location.href = `/obra/${json.novelId}`;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao importar.", "error");
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "w-full rounded-lg bg-graphite-800 border border-white/10 px-3 py-2.5 text-sm outline-none focus:border-royal-purple";

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="rounded-2xl border border-dashed border-white/20 bg-graphite-900 p-5 text-center">
        <p className="font-semibold">Só novels em texto</p>
        <p className="mt-1 text-sm text-white/60">
          Envie um EPUB de novel em texto ou um arquivo .txt. EPUB só de imagens
          (mangá/manhwa) é recusado.
        </p>
        <label className="mt-4 inline-block cursor-pointer rounded-full bg-white px-5 py-2.5 font-semibold text-black">
          {busy ? "Lendo arquivo…" : "Escolher EPUB ou .txt"}
          <input
            type="file"
            accept=".epub,.txt"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
            }}
          />
        </label>
        {parsed && (
          <div className="mt-4 text-left text-sm">
            <p className="text-emerald-300">
              {parsed.chapters.length} capítulo(s) detectado(s) — prévia:
            </p>
            <ul className="mt-2 max-h-40 overflow-auto space-y-1 text-white/70">
              {parsed.chapters.slice(0, 20).map((c) => (
                <li key={c.number} className="truncate">
                  {c.number}. {c.title} ({c.text.length.toLocaleString("pt-BR")} caracteres)
                </li>
              ))}
              {parsed.chapters.length > 20 && <li>…</li>}
            </ul>
            {parsed.coverDataUrl ? (
              <p className="mt-2 text-xs text-white/55">Capa encontrada no EPUB.</p>
            ) : (
              <p className="mt-2 text-xs text-white/55">
                Sem capa no arquivo: ela pode ser gerada por IA com o nome da obra.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Título da obra *" required className={inputClass} />
        <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Autor" className={inputClass} />
      </div>
      <textarea
        value={synopsis}
        onChange={(e) => setSynopsis(e.target.value)}
        placeholder="Sinopse (se não vier no EPUB, pode ser gerada por IA depois)"
        rows={4}
        className={inputClass}
      />

      <fieldset>
        <legend className="text-sm font-semibold mb-2">Categorias</legend>
        <div className="flex flex-wrap gap-2">
          {GENRES.map((genre) => {
            const active = genres.includes(genre);
            return (
              <button
                type="button"
                key={genre}
                onClick={() =>
                  setGenres((prev) =>
                    active ? prev.filter((g) => g !== genre) : [...prev, genre],
                  )
                }
                className={`rounded-full border px-3 py-1.5 text-xs ${
                  active
                    ? "border-royal-purple bg-royal-purple/20 font-bold"
                    : "border-white/15 text-white/70"
                }`}
              >
                {genre}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={isAdult}
          onChange={(e) => setIsAdult(e.target.checked)}
          className="h-4 w-4"
        />
        Obra da categoria <span className="font-bold text-royal-red">+18</span>
        (capa borrada e confirmação de idade)
      </label>

      <div className="rounded-2xl border border-white/10 bg-graphite-900 p-4 space-y-3">
        <h2 className="font-bold text-sm">Direitos da obra (obrigatório)</h2>
        <p className="text-xs text-white/60">
          Só publique obras próprias, licenciadas, autorizadas ou em domínio público.
        </p>
        <select
          value={rightsType}
          onChange={(e) => setRightsType(e.target.value)}
          required
          className={inputClass}
        >
          <option value="">Tipo de direito…</option>
          <option value="own">Obra própria (sou o autor)</option>
          <option value="licensed">Licenciada</option>
          <option value="authorized">Autorizada pelo autor/editora</option>
          <option value="public_domain">Domínio público</option>
        </select>
        <textarea
          value={rightsDeclaration}
          onChange={(e) => setRightsDeclaration(e.target.value)}
          placeholder="Declaração: ex. “Sou o autor desta obra e autorizo a publicação e tradução no TheuzKingNovel.”"
          required
          rows={3}
          className={inputClass}
        />
      </div>

      <button
        disabled={busy || !parsed}
        className="w-full rounded-xl bg-royal-purple px-4 py-3 font-bold disabled:opacity-50"
      >
        {busy ? "Publicando…" : "Publicar novel"}
      </button>
    </form>
  );
}
