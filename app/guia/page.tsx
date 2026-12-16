import { Logo } from "@/components/Logo";
import { GuideSteps } from "@/components/GuideSteps";

export default function GuiaPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Logo compact />
        <h1 className="page-title">Guia do TK NOVELS</h1>
      </div>
      <p className="text-sm leading-relaxed text-dim">
        O TK NOVELS é um site de leitura gratuita de novels, mangás,
        manhwas e manhuas — só obras próprias, licenciadas, autorizadas ou
        em domínio público. A obra entra no ar na hora; a tradução dos
        capítulos é feita pelo Muse depois que o admin aprova, e a chave
        NVIDIA de cada usuário serve para gerar capas com IA. A barra de
        baixo tem Início, Biblioteca, Pesquisar e Adicionar; Meu perfil,
        Ranking de leitores, Comunidade, Tradução, Ajustes e Minha estante
        ficam nos três pontinhos ⋮ no canto superior.
      </p>
      <GuideSteps />
    </div>
  );
}
