"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BookOpen, Camera, Star, Trophy } from "lucide-react";
import { PRESET_AVATARS } from "@/lib/avatars";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { levelProgress, levelTitle, xpForChapters } from "@/lib/xp";
import { useToast } from "./Toasts";

interface ProfileState {
  userId: string;
  username: string;
  avatarUrl: string | null;
  chaptersRead: number;
  worksStarted: number;
  favorites: number;
}

export function ProfilePanel() {
  const toast = useToast();
  const [profile, setProfile] = useState<ProfileState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function load() {
    const supabase = getBrowserSupabase();
    if (!supabase) {
      setLoaded(true);
      return;
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      setLoaded(true);
      return;
    }
    const uid = userData.user.id;
    const [{ data: me }, reads, works, favs] = await Promise.all([
      supabase.from("my_profile").select("username, avatar_url").maybeSingle(),
      supabase.from("chapter_reads").select("id", { count: "exact", head: true }).eq("user_id", uid),
      supabase.from("reading_history").select("id", { count: "exact", head: true }).eq("user_id", uid),
      supabase.from("favorites").select("id", { count: "exact", head: true }).eq("user_id", uid),
    ]);
    setProfile({
      userId: uid,
      username: me?.username ?? "leitor",
      avatarUrl: me?.avatar_url ?? null,
      chaptersRead: reads.count ?? 0,
      worksStarted: works.count ?? 0,
      favorites: favs.count ?? 0,
    });
    setLoaded(true);
  }

  useEffect(() => {
    load();
  }, []);

  async function saveAvatar(url: string) {
    const supabase = getBrowserSupabase();
    if (!supabase || !profile || saving) return;
    setSaving(true);
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ avatar_url: url })
        .eq("id", profile.userId);
      if (error) {
        toast("Não consegui salvar a foto. Tente de novo.", "error");
        return;
      }
      setProfile({ ...profile, avatarUrl: url });
      toast("Foto de perfil atualizada!", "success");
    } finally {
      setSaving(false);
    }
  }

  async function uploadPhoto(file: File) {
    const supabase = getBrowserSupabase();
    if (!supabase || !profile || saving) return;
    setSaving(true);
    try {
      // Redimensiona para 512px antes de enviar.
      const bitmap = await createImageBitmap(file);
      const size = Math.min(512, bitmap.width, bitmap.height);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      const side = Math.min(bitmap.width, bitmap.height);
      ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (!blob) throw new Error("blob");
      const path = `${profile.userId}/avatar-${Date.now()}.jpg`;
      const { error } = await supabase.storage.from("covers").upload(path, blob, {
        contentType: "image/jpeg",
        upsert: true,
      });
      if (error) {
        toast("Não consegui enviar a foto. Tente de novo.", "error");
        return;
      }
      const { data } = supabase.storage.from("covers").getPublicUrl(path);
      await saveAvatar(data.publicUrl);
    } catch {
      toast("Não consegui enviar a foto. Tente de novo.", "error");
    } finally {
      setSaving(false);
    }
  }

  if (!loaded) return <p className="text-sm text-dim">Carregando seu perfil…</p>;
  if (!profile) {
    return (
      <p className="text-sm text-dim">
        <Link href="/entrar" className="font-semibold text-accent hover:underline">
          Entre na sua conta
        </Link>{" "}
        para ver seu perfil, ganhar XP lendo e escolher sua foto.
      </p>
    );
  }

  const xp = xpForChapters(profile.chaptersRead);
  const { level, pct, next } = levelProgress(xp);

  return (
    <div className="space-y-6">
      <section className="panel p-4">
        <div className="flex items-center gap-4">
          {profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.avatarUrl} alt="Sua foto de perfil" className="h-20 w-20 rounded-full object-cover ring-2 ring-primary/60" />
          ) : (
            <span className="flex h-20 w-20 items-center justify-center rounded-full bg-primary text-3xl font-black text-white">
              {profile.username.slice(0, 1).toUpperCase()}
            </span>
          )}
          <div>
            <h2 className="text-xl font-bold">{profile.username}</h2>
            <p className="text-sm text-dim">
              Nível {level} · {levelTitle(level)}
            </p>
            <p className="mt-1 flex items-center gap-1 text-sm font-semibold text-amber-300">
              <Star className="h-4 w-4" aria-hidden /> {xp} XP
            </p>
          </div>
        </div>
        <div className="mt-4">
          <div className="h-3 overflow-hidden rounded-full bg-surface2">
            <div className="h-full rounded-full bg-gradient-to-r from-sky-400 via-red-500 to-violet-500 transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-dim">
            {xp} / {next} XP para o nível {level + 1} — cada capítulo lido vale 10 XP.
          </p>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl border border-line bg-surface2 px-2 py-3">
            <BookOpen className="mx-auto h-5 w-5 text-accent" aria-hidden />
            <p className="mt-1 text-lg font-bold">{profile.chaptersRead}</p>
            <p className="text-[11px] text-dim">capítulos lidos</p>
          </div>
          <div className="rounded-xl border border-line bg-surface2 px-2 py-3">
            <Star className="mx-auto h-5 w-5 text-amber-300" aria-hidden />
            <p className="mt-1 text-lg font-bold">{xp}</p>
            <p className="text-[11px] text-dim">XP total</p>
          </div>
          <div className="rounded-xl border border-line bg-surface2 px-2 py-3">
            <Trophy className="mx-auto h-5 w-5 text-violet-400" aria-hidden />
            <p className="mt-1 text-lg font-bold">{profile.worksStarted}</p>
            <p className="text-[11px] text-dim">obras começadas</p>
          </div>
        </div>
      </section>

      <section className="panel p-4">
        <h2 className="section-title">Foto de perfil</h2>
        <p className="mt-1 text-sm text-dim">
          Escolha um avatar de anime ou envie sua própria foto ou logo.
        </p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
          {PRESET_AVATARS.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={saving}
              onClick={() => saveAvatar(a.src)}
              className={`overflow-hidden rounded-full ring-2 transition hover:ring-primary ${profile.avatarUrl === a.src ? "ring-primary" : "ring-line"}`}
              aria-label={`Usar avatar ${a.label}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.src} alt={a.label} className="aspect-square w-full object-cover" />
            </button>
          ))}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) uploadPhoto(f);
            e.target.value = "";
          }}
        />
        <button type="button" className="btn-primary mt-4" disabled={saving} onClick={() => fileRef.current?.click()}>
          <Camera className="h-4 w-4" aria-hidden />
          {saving ? "Salvando…" : "Enviar minha foto ou logo"}
        </button>
      </section>
    </div>
  );
}
