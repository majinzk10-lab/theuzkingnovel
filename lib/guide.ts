/** Guia do site em 8 passos — usado na home, em /guia e em Ajustes. */
export const GUIDE_STEPS = [
  {
    title: "1. Crie sua conta",
    body: "Cada pessoa tem usuário e senha próprios, com estante, favoritos, histórico, chaves de IA só suas. Exemplo: você cria a conta, favorita uma novel e ela fica na sua estante para continuar depois.",
    href: "/cadastro",
    cta: "Criar conta",
  },
  {
    title: "2. Encontre uma obra",
    body: "Na página inicial, novels, mangás, manhwas e manhuas ficam em seções separadas. Na Biblioteca você pesquisa por título ou autor e filtra por categoria, idade e status. Exemplo: toque em “Cultivo” e veja só obras de cultivo.",
    href: "/biblioteca",
    cta: "Abrir a biblioteca",
  },
  {
    title: "3. Leia do seu jeito",
    body: "O leitor é tela cheia e fácil: tema escuro, claro ou sépia, fonte A−/A+, toque nas bordas para virar a página e marcador. Novel em outra língua? Use o botão “Traduzir no navegador” dentro do capítulo. Sua posição fica salva em “Continue de onde parou”, e dá para baixar a obra para ler offline.",
    href: "/biblioteca",
    cta: "Escolher uma obra",
  },
  {
    title: "4. Adicione uma obra",
    body: "Em Adicionar, envie um EPUB (novel em texto, ou mangá/manhwa/manhua em imagens), um TXT de novel (os capítulos são detectados pelos títulos, tipo “Capítulo 1”) ou vários CBZ/ZIP, um por capítulo. O site detecta nome, sinopse, tipo e tags sozinho, e você escolhe a capa: do arquivo, enviada por você ou gerada por IA. Direitos por caixinha: só obras próprias, licenciadas, autorizadas ou em domínio público.",
    href: "/adicionar",
    cta: "Adicionar obra",
  },
  {
    title: "5. Cadastre sua chave para gerar capas",
    body: "No menu ⋮ → Tradução, cole sua chave da NVIDIA e consinta com o uso. A chave serve para gerar a capa das suas obras com IA (botão embaixo da capa). A tradução dos capítulos é feita pelo Muse, depois que o admin aprova a tradução da obra. A chave fica criptografada, aparece só mascarada e você revoga quando quiser. Nunca compartilhe sua chave em chats. Tem guia de como gerar a chave grátis na própria tela.",
    href: "/traducao",
    cta: "Cadastrar chave",
  },
  {
    title: "6. Tradução dos capítulos",
    body: "Sua obra entra no ar na hora. A tradução é feita pelo Muse depois que o admin aprova: os capítulos são traduzidos e publicados já em português, com imagens das cenas. Enquanto a tradução não é aprovada (ou não fica pronta), o capítulo no original dá para ler com o tradutor do navegador, pelo botão dentro do capítulo. A capa também pode ser gerada por IA, no botão embaixo da capa (usa sua chave NVIDIA, cadastrada em Tradução no menu ⋮).",
    href: "/traducao",
    cta: "Gerar capa",
  },
  {
    title: "7. Ranking e crédito de quem ajudou a traduzir",
    body: "Quem ajuda a traduzir aparece no ranking dos colaboradores (top 5) e recebe crédito na página da obra.",
    href: "/traducao",
    cta: "Ver o ranking",
  },
  {
    title: "8. Categoria +18",
    body: "Obras +18 têm só o selinho +18 no canto: a capa aparece normal, sem borrão nem bloqueio.",
    href: "/biblioteca?idade=adult",
    cta: "Ver categoria +18",
  },
] as const;
