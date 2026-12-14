import { Logo } from "@/components/Logo";
import { GuideSteps } from "@/components/GuideSteps";

export default function GuiaPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Logo compact />
        <h1 className="page-title">Guia do TheuzKingNovel</h1>
      </div>
      <p className="text-sm leading-relaxed text-dim">
        O TheuzKingNovel é um site só de novels — próprias, licenciadas,
        autorizadas ou em domínio público — com leitura gratuita e tradução
        comunitária assistida por IA via NVIDIA ou Gemini, com a chave de cada usuário. A barra de baixo tem
        Início, Biblioteca, Pesquisar e Adicionar; Tradução, Ajustes e Minha
        estante ficam nos três pontinhos ⋮ no canto superior.
      </p>
      <GuideSteps />
    </div>
  );
}
