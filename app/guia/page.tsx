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

      <section aria-label="Como importar capítulos e novels" className="panel p-4">
        <h2 className="section-title">Como importar capítulos e novels</h2>
        <p className="mt-2 text-sm leading-relaxed text-dim">
          Qualquer pessoa com conta pode publicar uma obra própria,
          licenciada, autorizada ou em domínio público. É só tocar em{" "}
          <strong className="text-ink">Adicionar</strong> na barra de baixo e
          seguir os passos:
        </p>
        <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-dim">
          <li>
            <strong className="text-ink">Escolha o arquivo da obra.</strong>{" "}
            Formatos aceitos:
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>
                <strong className="text-ink">EPUB de texto</strong> — novel
                com capítulos em texto.
              </li>
              <li>
                <strong className="text-ink">EPUB de imagens</strong> —
                mangá, manhwa ou manhua com páginas em imagem.
              </li>
              <li>
                <strong className="text-ink">CBZ ou ZIP</strong> — um
                arquivo por capítulo de mangá/manhwa/manhua; pode selecionar
                vários de uma vez (eles entram na ordem dos nomes dos
                arquivos).
              </li>
              <li>
                <strong className="text-ink">TXT de novel</strong> — um
                arquivo único com os capítulos separados por títulos como
                “Capítulo 1” (o site detecta e separa sozinho), ou vários
                TXT, um por capítulo.
              </li>
            </ul>
          </li>
          <li>
            <strong className="text-ink">Confira a prévia.</strong> O site
            detecta nome, autor, sinopse, tipo (Novel, Mangá, Manhwa ou
            Manhua), tags e +18 automaticamente. Ajuste o que precisar antes
            de publicar — o nome de cada capítulo aparece como “número -
            nome” quando o texto traz o nome.
          </li>
          <li>
            <strong className="text-ink">Escolha a capa.</strong> Use a capa
            do arquivo, envie uma imagem sua ou gere uma com IA depois de
            publicar (botão “Gerar capa com IA” embaixo da capa, com sua
            chave NVIDIA cadastrada em Tradução).
          </li>
          <li>
            <strong className="text-ink">Marque os direitos.</strong> Na
            caixinha de direitos, confirme que a obra é sua, está em domínio
            público ou você tem autorização/licença para publicar.
          </li>
          <li>
            <strong className="text-ink">Publique.</strong> A obra entra no
            ar na hora. Arquivos grandes sobem em lotes — não feche a página
            até terminar. Se a obra estiver em outro idioma, a tradução
            aguarda a aprovação do admin; enquanto isso, dá para ler com o
            tradutor do navegador.
          </li>
          <li>
            <strong className="text-ink">Adicione mais capítulos depois.</strong>{" "}
            Em Adicionar, use “Adicionar capítulos a uma obra já feita?”,
            escolha a obra e envie os arquivos novos — sem precisar repetir
            sinopse, capa e direitos. Obras marcadas como concluídas saem
            dessa lista automaticamente.
          </li>
        </ol>
      </section>
    </div>
  );
}
