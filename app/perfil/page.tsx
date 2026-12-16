import { CircleUserRound } from "lucide-react";
import { ProfilePanel } from "@/components/ProfilePanel";

export const dynamic = "force-dynamic";

export default function PerfilPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <CircleUserRound className="h-7 w-7 text-accent" aria-hidden />
        <h1 className="page-title">Meu perfil</h1>
      </div>
      <ProfilePanel />
    </div>
  );
}
