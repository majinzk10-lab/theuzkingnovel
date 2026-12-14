"use client";

import { useState } from "react";
import { parseEpub, type EpubImportResult } from "@/lib/epub";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { GENRES } from "@/lib/types";
import { Upload } from "lucide-react";
import { useToast } from "./Toasts";

interface Parsed {
  title?: string;
  author?: string;
  synopsis?: string;
  language?: string;
  coverDataUrl?: string;
  chapters: { number: number; title: string; text: string }[];
  format: "epub" | "link";
}

/** Adicionar novel via EPUB de texto, com prévia e declaração de direitos. */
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
  const [link, setLink] = useState("");

  async function onLink() {
    const supabase = getBrowserSupabase();
    const { data: session } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
    if (!session.session) {
      toast("Entre na sua conta para adicionar pelo link.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/import-url", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.session.access_token}`,
        },
        body: JSON.stringify({ url: link }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Falha ao ler o link.");
      setParsed({ ...json, format: "link" });
      setTitle(json.title ?? "");
      toast(
        `Link lido: ${json.chapters.length} capítulo(s) com texto. Confira a prévia e declare os direitos.`,
        "success",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Falha ao ler o link.", "error");
    } finally {
      setBusy(false);
    }
  }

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
      } else {
        throw new Error("Envie um arquivo .epub de novel em texto.");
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
      toast("Escolha primeiro o arquivo EPUB.", "error");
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
      if (res.status === 409 && json.existingNovelId) {
        toast(json.error ?? "Esta obra já está adicionada.", "error");
        window.location.href = `/obra/${json.existingNovelId}`;
        return;
      }
      if (!res.ok) throw new Error(json.error ?? "Falha ao importar.");
      toast(`Obra publicada com ${json.chapters} capítulo(s).`, "success");
      window.location.href = `/obra/${json.novelId}`;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Erro ao importar.", "error");
    } finally {
      setBusy(false);
    }
  }

  const inputClass = "input";

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="rounded-2xl border border-dashed border-line bg-surface p-5 text-center">
        <p className="section-title">Só novels em texto</p>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          Envie um EPUB de novel em texto ou cole o link da obra num site
          público/livre (página com a lista de capítulos, sem login).
          EPUB só de imagens (mangá/manhwa) é recusado.
        </p>
        <div className="mx-auto mt-4 flex max-w-xl flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://site-publico.com/obra/nome-da-novel"
            aria-label="Link da obra"
            className="input flex-1"
          />
          <button
            type="button"
            onClick={onLink}
            disabled={busy || !link.trim()}
            className="btn-ghost"
          >
            {busy ? "Lendo link…" : "Ler link"}
          </button>
        </div>
        <label className="btn-primary mt-4 cursor-pointer">
          <Upload className="h-4 w-4" aria-hidden />
          {busy ? "Lendo arquivo…" : "Escolher EPUB"}
          <input
            type="file"
            accept=".epub,application/epub+zip"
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
            <ul className="mt-2 max-h-40 space-y-1 overflow-auto text-dim">
              {parsed.chapters.slice(0, 20).map((c) => (
                <li key={c.number} className="truncate">
                  {c.number}. {c.title} ({c.text.length.toLocaleString("pt-BR")} caracteres)
                </li>
              ))}
              {parsed.chapters.length > 20 && <li>…</li>}
            </ul>
            {parsed.coverDataUrl ? (
              <p className="mt-2 text-xs text-dim">Capa encontrada no EPUB.</p>
            ) : (
              <p className="mt-2 text-xs text-dim">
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
        <legend className="section-title mb-2.5">Categorias</legend>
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
                className={`chip ${active ? "chip-active" : ""} ${
                  genre === "+18" && !active ? "text-red-400" : ""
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
        Obra da categoria <span className="font-bold text-red-400">+18</span>
        (capa borrada e confirmação de idade)
      </label>

      <div className="panel space-y-3 p-4">
        <h2 className="section-title">Direitos da obra (obrigatório)</h2>
        <p className="text-xs text-dim">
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
        className="btn-primary w-full py-3"
      >
        {busy ? "Publicando…" : "Publicar novel"}
      </button>
    </form>
  );
}
