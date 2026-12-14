import Link from "next/link";
import { Logo } from "@/components/Logo";

const STEPS = [
  {
    title: "1. Crie sua conta",
    body: "Cada pessoa tem usuário e senha próprios, com estante, favoritos, histórico, fila de tradução e chave NVIDIA só seus. Exemplo: você cria a conta, favorita uma novel e ela fica na sua estante para continuar depois.",
    href: "/cadastro",
    cta: "Criar conta",
  },
  {
    title: "2. Encontre uma novel",
    body: "Na Biblioteca você pesquisa por título ou autor e filtra por categoria, idade e status. As categorias ficam enquadradas na página inicial. Exemplo: toque em “Cultivo” e veja só obras de cultivo.",
    href: "/biblioteca",
    cta: "Abrir a biblioteca",
  },
  {
    title: "3. Leia do seu jeito",
    body: "O leitor é tela cheia e fácil: tema escuro, claro ou sépia, fonte A−/A+, espaçamento e largura ajustáveis, botões grandes de Anterior/Próximo e marcador. Sua posição fica salva em “Continue de onde parou”.",
    href: "/biblioteca",
    cta: "Escolher uma obra",
  },
  {
    title: "4. Adicione uma obra (só novels)",
    body: "Em Adicionar, envie um EPUB de novel em texto ou um arquivo .txt. O site detecta os capítulos, mostra a prévia e pede a declaração de direitos: só obras próprias, licenciadas, autorizadas ou em domínio público. EPUB só de imagens (mangá/manhwa) é recusado.",
    href: "/adicionar",
    cta: "Adicionar novel",
  },
  {
    title: "5. Cadastre só sua chave NVIDIA",
    body: "No menu ⋮ → Tradução, cole sua chave da NVIDIA API e consinta com o uso. Não precisa escolher modelo: o site usa automaticamente o Nemotron 3.5 Lightning para traduzir e o FLUX.2-klein-4B para as imagens. A chave fica criptografada, aparece só mascarada e você revoga quando quiser. Nunca compartilhe sua chave em chats.",
    href: "/traducao",
    cta: "Cadastrar chave",
  },
  {
    title: "6. Traduza tudo de uma vez, em segundo plano",
    body: "Na página da obra, toque em “Traduzir tudo em segundo plano”. A tradução substitui o texto original (sem duplicar), confere o português parágrafo a parágrafo e já gera as imagens em Semi-Realistic Digital Anime Art embutidas no capítulo, salvas para todo mundo. Enquanto traduz, você navega e lê outra obra. Exemplo: capítulo com descrição de roupa e aparência ganha a ilustração junto ao parágrafo.",
    href: "/traducao",
    cta: "Ver minha fila",
  },
  {
    title: "7. Ranking e crédito de quem traduziu",
    body: "Quem traduz com a própria API aparece no ranking dos maiores doadores (só os números: capítulos, caracteres e obras) e recebe crédito embaixo da descrição da obra, na caixa “Tradução desta obra”.",
    href: "/traducao",
    cta: "Ver o ranking",
  },
  {
    title: "8. Categoria +18",
    body: "Obras +18 têm selo, capa borrada e confirmação de idade antes de abrir. A tradução e as imagens dessas obras também são feitas só com a NVIDIA, fielmente, sem censura do site.",
    href: "/biblioteca?idade=adult",
    cta: "Ver categoria +18",
  },
];

export default function GuiaPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Logo />
        <h1 className="text-xl font-black">Guia do TheuzKingNovel</h1>
      </div>
      <p className="text-sm text-white/70 leading-relaxed">
        O TheuzKingNovel é um site só de novels — próprias, licenciadas,
        autorizadas ou em domínio público — com leitura gratuita e tradução
        comunitária assistida por IA somente via NVIDIA. A barra de baixo tem
        Início, Biblioteca, Pesquisar e Adicionar; Tradução, Ajustes e Minha
        estante ficam nos três pontinhos ⋮ no canto superior.
      </p>
      <ol className="space-y-4">
        {STEPS.map((step) => (
          <li key={step.title} className="rounded-2xl border border-white/10 bg-graphite-900 p-5">
            <h2 className="font-bold">{step.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-white/75">{step.body}</p>
            <Link href={step.href} className="mt-3 inline-block text-sm font-semibold text-royal-purple hover:underline">
              {step.cta} →
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
