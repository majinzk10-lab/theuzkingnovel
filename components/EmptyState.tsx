import { CONFIG_PENDING_MESSAGE } from "@/lib/supabase/config";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/15 bg-graphite-900 p-6 text-center">
      <h2 className="font-semibold">{title}</h2>
      {children && <div className="mt-2 text-sm text-white/60">{children}</div>}
      {!isSupabaseConfigured() && (
        <p className="mt-3 text-xs text-amber-300/90">{CONFIG_PENDING_MESSAGE}</p>
      )}
    </div>
  );
}
