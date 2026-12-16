"use client";

import { useEffect, useState } from "react";
import { parseCbzFiles, parseEpub, type EpubImportResult } from "@/lib/epub";
import { splitTxtIntoChapters } from "@/lib/txt-import";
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
  chapters: { number: number; title: string; text: string; images?: string[] }[];
  format: "epub" | "txt";
}

/** Lê um .txt tentando UTF-8 e caindo para windows-1252 (acentos antigos). */
async function readTxtFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(buf);
  const bad = (utf8.match(/\uFFFD/g) ?? []).length;
  if (bad > Math.max(4, utf8.length / 500)) {
    return new TextDecoder("windows-1252").decode(buf);
  }
  return utf8;
}


const TAG_KEYWORDS: [string, string[]][] = [
  ["Ação", ["action", "ação", "battle", "luta", "war", "guerra"]],
  ["Aventura", ["adventure", "aventura", "journey", "quest"]],
  ["Comédia", ["comedy", "comédia", "funny", "humor"]],
  ["Drama", ["drama", "tragedy", "tragédia"]],
  ["Fantasia", ["fantasy", "fantasia", "magic", "magia", "dragon", "dragão", "elf", "demon", "demônio"]],
  ["Ficção científica", ["sci-fi", "science fiction", "ficção científica", "space", "espaço", "robot", "robô", "cyberpunk"]],
  ["Horror", ["horror", "terror", "zombie", "zumbi", "ghost", "fantasma"]],
  ["Mistério", ["mystery", "mistério", "detective", "detetive"]],
  ["Romance", ["romance", "love", "amor", "harem"]],
  ["Slice of Life", ["slice of life", "daily life", "vida cotidiana"]],
  ["Sobrenatural", ["supernatural", "sobrenatural", "vampire", "vampiro", "werewolf"]],
  ["Wuxia", ["wuxia", "martial arts", "artes marciais"]],
  ["Xianxia", ["xianxia", "immortal", "imortal", "cultivation", "cultivo"]],
  ["Xuanhuan", ["xuanhuan"]],
  ["Reencarnação", ["reincarnation", "reencarnação", "regressor", "regression", "second life"]],
  ["Sistema", ["system", "sistema", "level up", "player", "jogador"]],
  ["Cultivo", ["cultivation", "cultivo", "dao", "sect", "seita"]],
];

/** Detecta tipo, tags e +18 pelo nome/sinopse/capítulos do arquivo. */
function autoDetect(result: EpubImportResult, fallbackType: string) {
  const haystack = [
    result.title ?? "",
    result.synopsis ?? "",
    ...result.chapters.slice(0, 5).map((c) => c.title),
  ]
    .join(" ")
    .toLowerCase();
  let type = fallbackType;
  if (/manhwa/.test(haystack)) type = "Manhwa";
  else if (/manhua/.test(haystack)) type = "Manhua";
  else if (/mang[áa]/.test(haystack)) type = "Mangá";
  else if (result.chapters.some((c) => c.images && c.images.length > 0) && fallbackType === "Novel")
    type = "Manhwa";
  const tags = TAG_KEYWORDS.filter(([, words]) =>
    words.some((w) => haystack.includes(w)),
  ).map(([tag]) => tag);
  const adult =
    /\+18|adult|adulto|hentai|erotic|erótico|nsfw/.test(haystack);
  if (adult && !tags.includes("+18")) tags.push("+18");
  return { type, tags, adult };
}

/** Adicionar obra via EPUB/CBZ, com detecção automática e direitos. */
export function AddNovelForm() {
  const toast = useToast();
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [genres, setGenres] = useState<string[]>([]);
  const [isAdult, setIsAdult] = useState(false);
  const [workType, setWorkType] = useState("Novel");
  const [rightsType, setRightsType] = useState("");
  const [rightsDeclaration, setRightsDeclaration] = useState("");
  const [busy, setBusy] = useState(false);
  const [coverMode, setCoverMode] = useState<"arquivo" | "manual" | "ia">("arquivo");
  const [manualCover, setManualCover] = useState<string | undefined>(undefined);
  const [existingNovel, setExistingNovel] = useState("");
  const [myNovels, setMyNovels] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const { data: novels } = await supabase
        .from("novels")
        .select("id, title, status")
        .eq("owner_id", data.session.user.id)
        .order("created_at", { ascending: false });
      // Obra concluída não recebe capítulos novos: sai da lista.
      setMyNovels((novels ?? []).filter((n) => n.status !== "completed"));
    });
  }, []);
  async function onFiles(files: File[]) {
    setBusy(true);
    try {
      if (files.some((f) => /\.txt$/i.test(f.name))) {
        // Novel em .txt: um arquivo com capítulos por título, ou vários
        // arquivos (um por capítulo). Os capítulos são detectados pelos
        // títulos ("Capítulo 1", "Chapter 2"...); sem títulos, o texto é
        // fatiado em partes.
        const txtFiles = files
          .filter((f) => /\.txt$/i.test(f.name))
          .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
        let title: string | undefined;
        let author: string | undefined;
        const chapters: Parsed["chapters"] = [];
        for (const file of txtFiles) {
          const raw = await readTxtFile(file);
          const result = splitTxtIntoChapters(raw);
          if (!title && result.title) title = result.title;
          if (!author && result.author) author = result.author;
          for (const c of result.chapters) {
            const fallbackTitle =
              txtFiles.length > 1 && /^Capítulo \d+$/.test(c.title)
                ? file.name.replace(/\.txt$/i, "")
                : c.title;
            chapters.push({
              number: chapters.length + 1,
              title: fallbackTitle,
              text: c.text,
            });
          }
        }
        if (chapters.length === 0) {
          throw new Error("Não encontrei capítulos nesse .txt. Confira se o arquivo tem texto.");
        }
        const result: EpubImportResult = { title, author, chapters };
        setParsed({ ...result, format: "txt" });
        setTitle(result.title ?? txtFiles[0].name.replace(/\.txt$/i, ""));
        setAuthor(result.author ?? "");
        setWorkType("Novel");
        const detected = autoDetect(result, "Novel");
        setGenres(detected.tags);
        setIsAdult(detected.adult);
        toast(`TXT lido: ${chapters.length} capítulo(s) detectado(s). Confira a prévia abaixo.`, "success");
      } else if (files.some((f) => /\.(cbz|zip)$/i.test(f.name))) {
        const result = await parseCbzFiles(files);
        setParsed({ ...result, format: "epub" });
        setTitle(result.title ?? "");
        setSynopsis(result.synopsis ?? "");
        const detected = autoDetect(result, workType);
        setWorkType(detected.type);
        setGenres(detected.tags);
        setIsAdult(detected.adult);
        toast(
          `CBZ lido: ${result.chapters.length} capítulo(s), ${result.chapters.reduce((a, c) => a + (c.images?.length ?? 0), 0)} página(s).`,
          "success",
        );
      } else if (/\.epub$/i.test(files[0].name)) {
        const file = files[0];
        const result: EpubImportResult = await parseEpub(file);
        setParsed({ ...result, format: "epub" });
        setTitle(result.title ?? "");
        setAuthor(result.author ?? "");
        setSynopsis(result.synopsis ?? "");
        const detected = autoDetect(result, workType);
        setWorkType(detected.type);
        setGenres(detected.tags);
        setIsAdult(detected.adult);
        toast(`EPUB lido: ${result.chapters.length} capítulo(s) em texto.`, "success");
      } else {
        throw new Error("Envie um EPUB, um TXT ou arquivos CBZ/ZIP por capítulo.");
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
      toast("Escolha primeiro o arquivo (EPUB, TXT ou CBZ).", "error");
      return;
    }
    if (!existingNovel && !rightsType) {
      toast("Marque a caixinha de direitos da obra.", "error");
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
      // Páginas sobem direto ao Storage (CBZ grande não cabe no corpo).
      let chaptersToSend = parsed.chapters;
      const allImages = parsed.chapters.flatMap((c) => c.images ?? []);
      if (allImages.length > 0) {
        toast(`Enviando ${allImages.length} página(s)…`, "success");
        const exts = allImages.map((img) => {
          const m = img.match(/^data:image\/(\w+)/);
          return m ? m[1].replace("jpeg", "jpg") : "jpg";
        });
        const upRes = await fetch("/api/page-upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.session.access_token}`,
          },
          body: JSON.stringify({ exts }),
        });
        const upJson = await upRes.json().catch(() => ({}));
        if (!upRes.ok) throw new Error(upJson.error ?? "Falha ao preparar envio das páginas.");
        const paths: string[] = [];
        for (let i = 0; i < allImages.length; i++) {
          const blob = await (await fetch(allImages[i])).blob();
          const { error } = await supabase.storage
            .from("chapter-images")
            .uploadToSignedUrl(upJson.uploads[i].path, upJson.uploads[i].token, blob);
          if (error) throw new Error(`Falha ao enviar página ${i + 1}: ${error.message}`);
          paths.push(upJson.uploads[i].path);
        }
        let cursor = 0;
        chaptersToSend = parsed.chapters.map((c) => ({
          ...c,
          images: (c.images ?? []).map(() => paths[cursor++]),
        }));
      }
      if (existingNovel) {
        const { count } = await supabase
          .from("chapters")
          .select("id", { count: "exact", head: true })
          .eq("novel_id", existingNovel);
        let start = (count ?? 0) + 1;
        for (let i = 0; i < chaptersToSend.length; ) {
          let end = i;
          let size = 0;
          while (end < chaptersToSend.length && size < 600_000) {
            size += (chaptersToSend[end].text?.length ?? 0) + 500;
            end++;
          }
          const batchRes = await fetch("/api/import-chapters", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${session.session.access_token}`,
            },
            body: JSON.stringify({
              novelId: existingNovel,
              startNumber: start,
              chapters: chaptersToSend.slice(i, end),
            }),
          });
          const batchJson = await batchRes.json().catch(() => ({}));
          if (!batchRes.ok) throw new Error(batchJson.error ?? "Falha ao adicionar capítulos.");
          start += end - i;
          i = end;
        }
        toast(`${chaptersToSend.length} capítulo(s) adicionados à obra.`, "success");
        window.location.href = `/obra/${existingNovel}`;
        return;
      }
      let firstBatch = 0;
      let firstSize = 0;
      while (
        firstBatch < chaptersToSend.length &&
        firstSize < 600_000
      ) {
        firstSize += (chaptersToSend[firstBatch].text?.length ?? 0) + 500;
        firstBatch++;
      }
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
          genres: [
          workType,
          ...genres.filter((g) => g !== workType),
          ...(isAdult && !genres.includes("+18") ? ["+18"] : []),
        ],
          originalLanguage: parsed.language,
          isAdult,
          rightsType,
          rightsDeclaration,
          sourceFormat: parsed.format,
          chapters: chaptersToSend.slice(0, firstBatch),
          coverDataUrl:
            coverMode === "manual"
              ? manualCover
              : coverMode === "arquivo"
                ? parsed.coverDataUrl
                : undefined,
          aiCover: coverMode === "ia",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409 && json.existingNovelId) {
        toast(json.error ?? "Esta obra já está adicionada.", "error");
        window.location.href = `/obra/${json.existingNovelId}`;
        return;
      }
      if (!res.ok) throw new Error(json.error ?? "Falha ao importar.");
      // Restante dos capítulos em lotes (obra grande não cabe num envio só).
      for (let i = firstBatch; i < chaptersToSend.length; ) {
        let end = i;
        let size = 0;
        while (end < chaptersToSend.length && size < 600_000) {
          size += (chaptersToSend[end].text?.length ?? 0) + 500;
          end++;
        }
        toast(`Publicando capítulos ${i + 1}–${end} de ${chaptersToSend.length}…`, "success");
        const batchRes = await fetch("/api/import-chapters", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.session.access_token}`,
          },
          body: JSON.stringify({
            novelId: json.novelId,
            startNumber: i + 1,
            chapters: chaptersToSend.slice(i, end),
          }),
        });
        const batchJson = await batchRes.json().catch(() => ({}));
        if (!batchRes.ok) throw new Error(batchJson.error ?? "Falha ao publicar lote de capítulos.");
        i = end;
      }
      toast(
        json.pendingTranslation
          ? `Obra publicada com ${chaptersToSend.length} capítulo(s)! A tradução feita pelo Muse entra depois da aprovação do admin; até lá, a leitura é com o tradutor do navegador.`
          : `Obra publicada com ${chaptersToSend.length} capítulo(s).`,
        "success",
      );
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
      <div className="panel space-y-2 p-4">
        <label className="section-title block" htmlFor="existing-novel">
          Adicionar capítulos a uma obra já feita?
        </label>
        <select
          id="existing-novel"
          value={existingNovel}
          onChange={(e) => setExistingNovel(e.target.value)}
          className="input w-full"
        >
          <option value="">Não, é uma obra nova</option>
          {myNovels.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title}
            </option>
          ))}
        </select>
        {existingNovel && (
          <p className="text-xs text-dim">
            Só os capítulos do arquivo entram, no fim da obra. Sem sinopse,
            capa ou direitos de novo.
          </p>
        )}
      </div>
      <div className="rounded-2xl border border-dashed border-line bg-surface p-5 text-center">
        <p className="section-title">Novel, mangá, manhwa e manhua</p>
        <p className="mt-1.5 text-sm leading-relaxed text-dim">
          Envie um EPUB (novel em texto para traduzir, ou mangá/manhwa/
          manhua em imagens), um TXT de novel (capítulos detectados pelos
          títulos) ou vários CBZ/ZIP, um por capítulo.
        </p>

        <label className="btn-primary mt-4 cursor-pointer">
          <Upload className="h-4 w-4" aria-hidden />
          {busy ? "Lendo arquivo…" : "Escolher EPUB, TXT ou CBZ"}
          <input
            type="file"
            accept=".epub,.txt,.cbz,.zip,application/epub+zip,application/zip,text/plain"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              if (files.length > 0) onFiles(files);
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

      <fieldset>
        <legend className="section-title mb-2.5">Tipo da obra</legend>
        <div className="flex flex-wrap gap-2">
          {["Novel", "Mangá", "Manhwa", "Manhua"].map((t) => (
            <button
              type="button"
              key={t}
              onClick={() => setWorkType(t)}
              className={`chip ${workType === t ? "chip-active" : ""}`}
            >
              {t}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-dim">
          Mangá, manhwa e manhua entram pelas páginas em imagem do EPUB,
          sem tradução — é só ler e atualizar a página.
        </p>
      </fieldset>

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
        <legend className="section-title mb-2.5">Capa da obra</legend>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["arquivo", "Do arquivo"],
              ["manual", "Enviar imagem"],
              ["ia", "Gerar com IA (NVIDIA)"],
            ] as const
          ).map(([value, label]) => (
            <button
              type="button"
              key={value}
              onClick={() => setCoverMode(value)}
              className={`chip ${coverMode === value ? "chip-active" : ""}`}
            >
              {label}
            </button>
          ))}
        </div>
        {coverMode === "manual" && (
          <label className="btn-ghost mt-3 cursor-pointer">
            <Upload className="h-4 w-4" aria-hidden />
            {manualCover ? "Trocar imagem da capa" : "Escolher imagem da capa"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setManualCover(String(reader.result));
                reader.readAsDataURL(file);
              }}
            />
          </label>
        )}
        {coverMode === "ia" && (
          <p className="mt-2 text-xs text-dim">
            A capa é gerada com o nome da obra usando sua chave NVIDIA
            (cadastre em Tradução). Sem chave, a obra fica sem capa por enquanto.
          </p>
        )}
        {(coverMode === "manual" ? manualCover : parsed?.coverDataUrl) &&
          coverMode !== "ia" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={coverMode === "manual" ? manualCover : parsed?.coverDataUrl}
              alt="Prévia da capa"
              className="mt-3 h-40 rounded-xl object-cover"
            />
          )}
      </fieldset>

      <fieldset>
        <legend className="section-title mb-2.5">Categorias</legend>
        <div className="flex flex-wrap gap-2">
          {GENRES.map((genre) => {
            const active = genres.includes(genre);
            return (
              <button
                type="button"
                key={genre}
                onClick={() => {
                  if (genre === "+18") setIsAdult(!active);
                  setGenres((prev) =>
                    active ? prev.filter((g) => g !== genre) : [...prev, genre],
                  );
                }}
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
        (só o selinho +18)
      </label>

      <div className="panel space-y-3 p-4">
        <h2 className="section-title">Direitos da obra (obrigatório)</h2>
        <p className="text-xs text-dim">
          Marque uma caixinha. Só publique obras próprias, licenciadas,
          autorizadas ou em domínio público.
        </p>
        {[
          ["own", "Sou o autor desta obra"],
          ["public_domain", "É domínio público"],
          ["authorized", "Tenho autorização/licença do autor ou editora"],
        ].map(([value, label]) => (
          <label key={value} className="flex items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={rightsType === value}
              onChange={() => {
                setRightsType(value);
                setRightsDeclaration(
                  value === "own"
                    ? "Sou o autor desta obra e autorizo a publicação e tradução no TheuzKingNovel."
                    : value === "public_domain"
                      ? "Esta obra está em domínio público."
                      : "Tenho autorização/licença para publicar e traduzir esta obra no TheuzKingNovel.",
                );
              }}
              className="h-4 w-4"
            />
            {label}
          </label>
        ))}
      </div>

      <button
        disabled={busy || !parsed}
        className="btn-primary w-full py-3"
      >
        {busy ? "Publicando…" : existingNovel ? "Adicionar capítulos" : "Publicar obra"}
      </button>
    </form>
  );
}
