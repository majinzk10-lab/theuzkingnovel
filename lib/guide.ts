/** Guia do site em 8 passos — usado na home, em /guia e em Ajustes. */
export const GUIDE_STEPS = [
  {
    title: "1. Crie sua conta",
    body: "Cada pessoa tem usuário e senha próprios, com estante, favoritos, histórico, fila de imagens e chaves de IA só suas. Exemplo: você cria a conta, favorita uma novel e ela fica na sua estante para continuar depois.",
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
    body: "Em Adicionar, envie um EPUB (novel em texto, ou mangá/manhwa/manhua em imagens) ou vários CBZ/ZIP, um por capítulo. O site detecta nome, sinopse, tipo e tags sozinho, e você escolhe a capa: do arquivo, enviada por você ou gerada por IA. Direitos por caixinha: só obras próprias, licenciadas, autorizadas ou em domínio público.",
    href: "/adicionar",
    cta: "Adicionar obra",
  },
  {
    title: "5. Cadastre só sua chave NVIDIA",
    body: "No menu ⋮ → Imagens, cole sua chave da NVIDIA e consinta com o uso. Pode cadastrar várias chaves e doar para a fila de todo mundo: elas revezam sozinhas. A chave fica criptografada, aparece só mascarada e você revoga quando quiser. Nunca compartilhe sua chave em chats. Tem guia de como gerar a chave grátis na própria tela.",
    href: "/traducao",
    cta: "Cadastrar chave",
  },
  {
    title: "6. Gere as imagens em segundo plano",
    body: "Na página da obra, toque em “Gerar imagens em segundo plano”. Várias máquinas ilustram capítulos diferentes ao mesmo tempo, nas cenas com aparência, roupas, instrumentos e lugares, no estilo anime. A leitura traduzida é pelo tradutor do navegador, dentro do capítulo.",
    href: "/traducao",
    cta: "Ver minha fila",
  },
  {
    title: "7. Ranking e crédito de quem doou a API",
    body: "Quem gera imagens com a própria API aparece no ranking dos colaboradores (top 5, nome e capítulos) e recebe crédito embaixo da descrição da obra.",
    href: "/traducao",
    cta: "Ver o ranking",
  },
  {
    title: "8. Categoria +18",
    body: "Obras +18 têm selo, capa borrada e confirmação de idade antes de abrir. As imagens dessas obras são geradas com a chave NVIDIA doada, fielmente às cenas — se o provedor bloquear, o erro aparece, sem troca escondida.",
    href: "/biblioteca?idade=adult",
    cta: "Ver categoria +18",
  },
] as const;
