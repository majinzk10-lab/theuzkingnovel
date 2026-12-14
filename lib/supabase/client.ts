"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../env";
import { isSupabaseConfigured } from "./config";

let browserClient: SupabaseClient | null = null;

/** Cliente do navegador (chave anon + RLS). Null se não configurado. */
export function getBrowserSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!browserClient) {
    browserClient = createClient(
      SUPABASE_URL!,
      SUPABASE_ANON_KEY!,
    );
  }
  return browserClient;
}
