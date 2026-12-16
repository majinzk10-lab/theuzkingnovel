"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { getBrowserSupabase } from "@/lib/supabase/client";

const PUBLIC_PATHS = ["/acesso", "/entrar", "/cadastro", "/termos", "/privacidade", "/direitos"];

/**
 * Mantém o cookie de acesso em dia com a conta: ao abrir o site (e a cada
 * login/logout), sincroniza com o servidor. Sem acesso liberado, manda
 * para a tela de acesso; com acesso, sai dela.
 */
export function AccessSync() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    let cancelled = false;

    async function sync() {
      const { data } = await supabase!.auth.getSession();
      const headers: Record<string, string> = data.session
        ? { Authorization: `Bearer ${data.session.access_token}` }
        : {};
      const res = await fetch("/api/access/session", { method: "POST", headers }).catch(() => null);
      const json = (await res?.json().catch(() => null)) as { access?: boolean } | null;
      if (cancelled) return;
      const access = Boolean(json?.access);
      const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
      if (!access && !isPublic) {
        router.replace("/acesso");
      } else if (access && pathname === "/acesso") {
        router.replace("/");
        router.refresh();
      }
    }

    void sync();
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      void sync();
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return null;
}
