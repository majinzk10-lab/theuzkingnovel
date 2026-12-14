/** Guia do site em 8 passos — usado na home, em /guia e em Ajustes. */
export const GUIDE_STEPS = [
  {
    title: "1. Crie sua conta",
    body: "Cada pessoa tem usuário e senha próprios, com estante, favoritos, histórico, fila de tradução e chaves de IA só suas. Exemplo: você cria a conta, favorita uma novel e ela fica na sua estante para continuar depois.",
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
    body: "O leitor é tela cheia e fácil: tema escuro, claro ou sépia, fonte A−/A+, espaçamento e largura ajustáveis, toque nas bordas para virar a página e marcador. Sua posição fica salva em “Continue de onde parou”.",
    href: "/biblioteca",
    cta: "Escolher uma obra",
  },
  {
    title: "4. Adicione uma obra (só novels)",
    body: "Em Adicionar, envie um EPUB de novel em texto. O site detecta os capítulos, mostra a prévia e pede a declaração de direitos: só obras próprias, licenciadas, autorizadas ou em domínio público. EPUB só de imagens (mangá/manhwa) é recusado. Se a obra já estiver no site, ele avisa e abre a que já existe.",
    href: "/adicionar",
    cta: "Adicionar novel",
  },
  {
    title: "5. Cadastre só sua chave NVIDIA ou Gemini",
    body: "No menu ⋮ → Tradução, cole sua chave da NVIDIA ou do Gemini (ou as duas) e consinta com o uso. Não precisa escolher modelo: nos dois o site traduz e gera as imagens automaticamente no mesmo trabalho — e quem traduz e quem ilustra são escolhas separadas (ex.: traduzir com o Gemini e ilustrar com o FLUX da NVIDIA, o recomendado para +18). A chave fica criptografada, aparece só mascarada e você revoga quando quiser. Nunca compartilhe sua chave em chats.",
    href: "/traducao",
    cta: "Cadastrar chave",
  },
  {
    title: "6. Traduza tudo de uma vez, em segundo plano",
    body: "Na página da obra, toque em “Traduzir tudo em segundo plano”. A tradução substitui o texto original (sem duplicar), confere o português parágrafo a parágrafo e já gera as imagens em Semi-Realistic Digital Anime Art embutidas no capítulo, salvas para todo mundo. Enquanto traduz, você navega e lê outra obra — um aviso flutuante mostra o andamento. Exemplo: capítulo com descrição de roupa e aparência ganha a ilustração junto ao parágrafo.",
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
    body: "Obras +18 têm selo, capa borrada e confirmação de idade antes de abrir. A tradução e as imagens dessas obras são feitas com a chave que você escolher (NVIDIA ou Gemini), fielmente, sem censura do site — se o provedor bloquear, o erro aparece, sem troca escondida.",
    href: "/biblioteca?idade=adult",
    cta: "Ver categoria +18",
  },
] as const;
