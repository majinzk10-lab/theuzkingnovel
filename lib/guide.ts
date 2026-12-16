/** Guia do site em 8 passos — usado na home, em /guia e em Ajustes. */
export const GUIDE_STEPS = [
  {
    title: "1. Crie sua conta",
    body: "Cada pessoa tem usuário e senha próprios, com foto de perfil (sua foto ou logo, ou um avatar de anime pronto), estante, favoritos, histórico e XP de leitura. Exemplo: você cria a conta, favorita uma novel e ela fica na sua estante para continuar depois.",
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
    body: "O leitor é tela cheia e fácil: tema escuro, claro ou sépia, fonte A−/A+, toque nas bordas para virar a página e marcador. Quando a obra tem tradução do Muse, você escolhe “Traduzido pelo Muse” ou “Original” na lista de capítulos e dentro do leitor. Capítulo ainda no original? Use o tradutor do navegador dentro do capítulo. Sua posição fica salva em “Continue de onde parou”, e dá para baixar a obra para ler offline, com as imagens e o progresso na tela.",
    href: "/biblioteca",
    cta: "Escolher uma obra",
  },
  {
    title: "4. Adicione uma obra",
    body: "Em Adicionar, escolha o arquivo da obra: EPUB de texto (novel), EPUB de imagens (mangá/manhwa/manhua), CBZ/ZIP (um por capítulo) ou TXT de novel (um arquivo com os capítulos separados por títulos como “Capítulo 1”, ou vários TXT, um por capítulo). O site detecta nome, autor, sinopse, tipo e tags sozinho — confira e ajuste na prévia antes de publicar. Escolha a capa (do arquivo, enviada por você ou gerada por IA) e marque a caixinha de direitos: só obras próprias, licenciadas, autorizadas ou em domínio público. Para continuar uma obra que já existe, use “Adicionar capítulos a uma obra já feita?” na mesma tela. Veja o passo a passo completo na seção “Como importar capítulos e novels” do Guia.",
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
    body: "Sua obra entra no ar na hora. A tradução é feita pelo Muse depois que o admin aprova: os capítulos são traduzidos e publicados já em português, e podem trazer imagens das cenas. Enquanto a tradução não é aprovada (ou não fica pronta), o capítulo no original dá para ler com o tradutor do navegador, pelo botão dentro do capítulo. A capa também pode ser gerada por IA, no botão embaixo da capa (usa sua chave NVIDIA, cadastrada em Tradução no menu ⋮). Obra completa ou totalmente traduzida perde automaticamente esses botões.",
    href: "/traducao",
    cta: "Gerar capa",
  },
  {
    title: "7. Perfil, XP, rankings e comunidade",
    body: "Ler um capítulo até a metade vale +10 XP: em Meu perfil (menu ⋮) você vê sua foto, seu nível, seu XP e quantos capítulos já leu. O Ranking de leitores (menu ⋮) tem o pódio dos 3 maiores leitores. Quem ajuda a traduzir aparece no ranking de colaboradores (top 5, na tela Tradução) e recebe crédito na página da obra. Na Comunidade (menu ⋮) dá para deixar recados no mural e ver os comentários recentes das obras.",
    href: "/ranking",
    cta: "Ver o ranking de leitores",
  },
  {
    title: "8. Categoria +18",
    body: "Obras +18 têm só o selinho +18 no canto: a capa aparece normal, sem borrão nem bloqueio.",
    href: "/biblioteca?idade=adult",
    cta: "Ver categoria +18",
  },
] as const;
