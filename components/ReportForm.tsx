"use client";

import { useState } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";
import { useToast } from "./Toasts";

/** Denúncia / pedido de remoção por direitos. */
export function ReportForm() {
  const toast = useToast();
  const [novelTitle, setNovelTitle] = useState("");
  const [reason, setReason] = useState("copyright");
  const [details, setDetails] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase) {
      toast("Site ainda sem Supabase configurado.", "error");
      return;
    }
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      toast("Entre na sua conta para enviar a denúncia.", "error");
      return;
    }
    setBusy(true);
    const { data: novel } = await supabase
      .from("novels")
      .select("id")
      .ilike("title", novelTitle.trim())
      .limit(1)
      .maybeSingle();
    if (!novel) {
      setBusy(false);
      toast("Não encontrei uma obra com esse título exato. Confira o nome na página da obra.", "error");
      return;
    }
    const reasonLabels: Record<string, string> = {
      copyright: "Direitos autorais / sem autorização",
      adult: "Conteúdo +18 sem marcação",
      abuse: "Abuso, spam ou assédio",
      other: "Outro",
    };
    const { error } = await supabase.from("reports").insert({
      reporter_id: userData.user.id,
      target_type: "novel",
      target_id: novel.id,
      reason: reasonLabels[reason] ?? reason,
      details: `Contato: ${contact}\n\n${details}`.slice(0, 2000),
    });
    setBusy(false);
    if (error) {
      toast(error.message, "error");
      return;
    }
    toast("Denúncia registrada. Obrigado por avisar.", "success");
    setNovelTitle("");
    setDetails("");
  }

  const inputClass =
    "w-full rounded-lg bg-graphite-800 border border-white/10 px-3 py-2.5 text-sm outline-none focus:border-royal-purple";

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-white/10 bg-graphite-900 p-5">
      <h2 className="font-bold">Denunciar ou pedir remoção</h2>
      <input value={novelTitle} onChange={(e) => setNovelTitle(e.target.value)} placeholder="Título da obra" required className={inputClass} />
      <select value={reason} onChange={(e) => setReason(e.target.value)} className={inputClass}>
        <option value="copyright">Direitos autorais / sem autorização</option>
        <option value="adult">Conteúdo +18 sem marcação</option>
        <option value="abuse">Abuso, spam ou assédio</option>
        <option value="other">Outro</option>
      </select>
      <textarea
        value={details}
        onChange={(e) => setDetails(e.target.value)}
        placeholder="Explique: quem é o autor/editora, qual é a sua relação com a obra, links que comprovem…"
        required
        rows={5}
        className={inputClass}
      />
      <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Seu e-mail para retorno" type="email" className={inputClass} />
      <button disabled={busy} className="rounded-lg bg-royal-purple px-5 py-2.5 font-semibold disabled:opacity-50">
        {busy ? "Enviando…" : "Enviar denúncia"}
      </button>
    </form>
  );
}
