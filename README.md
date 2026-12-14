# TheuzKingNovel — TKN

Plataforma pública em português brasileiro (pt-BR) de leitura gratuita e
tradução comunitária de novels — **somente** obras próprias, licenciadas,
autorizadas pelo detentor dos direitos ou em domínio público.

> Mangás e manhwas **não** fazem parte do projeto. O foco é texto: novels.

A ideia central: cada pessoa tem sua própria conta (usuário e senha
individuais), importa uma obra (EPUB ou `.txt`), e a tradução para pt-BR é
feita com a **chave NVIDIA API do próprio usuário** — ninguém compartilha
chave com ninguém, e a chave nunca deve ser colada em chat, issue ou commit.
As imagens geradas por IA (capa e ilustrações em trechos importantes dos
capítulos) também usam a NVIDIA API. Uma vez traduzido/gerado, o conteúdo
fica salvo para todos os leitores, sem precisar gerar de novo.

## O que o site faz (escopo do projeto)

- **Leitura** — leitor simples e leve, pensado para celular (PWA instalável).
  Barra inferior com Início, Biblioteca, Pesquisar e Adicionar; Ajustes e
  Tradução ficam no menu de três pontinhos no canto superior.
- **Biblioteca pessoal** — continuar a última obra de onde parou.
- **Importação** — obras via arquivo EPUB ou `.txt`. Quando o EPUB não traz
  capa ou sinopse, elas podem ser geradas por IA (a capa traz o nome da obra
  na imagem).
- **Tradução em segundo plano** — ao apertar para traduzir, a tradução roda
  em fila, capítulo a capítulo, substituindo o texto original (sem duplicar
  original + traduzido) e seguindo em sequência até esgotar o limite da API
  informada pelo usuário. Dá para continuar navegando e lendo enquanto
  traduz. Avisos de conclusão/erro aparecem uma vez, somem em segundos e
  têm X para fechar (sem histórico de erros na tela).
- **Imagens junto com a tradução** — no mesmo ato de traduzir o capítulo,
  as ilustrações já são geradas e embutidas no texto, salvas para todo
  mundo. Estilo: *Semi-Realistic Digital Anime Art*, respeitando roupa,
  estilo e aparência dos personagens.
- **Categorias** — incluindo categoria +18, bem enquadrada/separada das
  demais. Tanto obras normais quanto +18 usam **só a NVIDIA** (tradução e
  imagens); não há outra API de IA no projeto.
- **Comunidade** — ranking dos maiores doadores de API mostrando **só
  números** (quantidade doada/traduzida) e crédito de quem traduziu com a
  própria API abaixo da descrição da obra.
- **Guia no site** — a descrição/página inicial explica e exemplifica o uso
  para quem está chegando.
- **Logo** — “TKN”, com T azul, K vermelho e N roxo.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend / PWA | Next.js + TypeScript + Tailwind CSS |
| Banco, login e arquivos | Supabase (Postgres + Auth e-mail/senha + Storage) |
| Fila e trabalho em segundo plano | Redis + BullMQ (worker em processo separado) |
| Tradução (IA) | NVIDIA API — Nemotron 3.5 Lightning (modelo rápido; ver `.env.example`) |
| Imagens (IA) | NVIDIA API — `black-forest-labs/flux.2-klein-4b` (FLUX.2-klein-4b) |

Observações importantes da stack:

- A chave NVIDIA é **do usuário**, informada por ele na própria conta.
  Basta informar a chave; o modelo é automático/configurado no servidor
  (ver variáveis `NVIDIA_TRANSLATION_MODEL` e `NVIDIA_IMAGE_MODEL`).
- O worker (BullMQ) é um **processo contínuo separado** do site. Ele não
  roda em ambiente serverless (ex.: Vercel): precisa de um lugar que rode
  processo 24h (Railway, Render, VPS etc.). Detalhes em
  [`docs/IMPLANTACAO.md`](docs/IMPLANTACAO.md).
- Segredos do servidor (ex.: `SUPABASE_SERVICE_ROLE_KEY`,
  `CREDENTIALS_MASTER_KEY`) nunca vão para o navegador nem para o Git.

## Estrutura de pastas esperada

```text
theuzkingnovel-public/
├── app/                  # Rotas e páginas do Next.js (App Router)
│   ├── (public)/         #   Início, obra, capítulo, pesquisa, categorias
│   ├── (auth)/           #   Entrar / criar conta
│   ├── biblioteca/       #   Biblioteca pessoal e "continuar lendo"
│   ├── adicionar/        #   Importação EPUB / .txt
│   ├── ajustes/          #   Conta, chave NVIDIA, preferências do leitor
│   └── api/              #   Route handlers (fila, status, webhooks internos)
├── components/           # Componentes de UI reutilizáveis (leitor, cards, menus)
├── lib/                  # Lógica compartilhada
│   ├── supabase/         #   Clientes Supabase (navegador e servidor)
│   ├── queue/            #   Fila BullMQ (produtor) e tipos de job
│   ├── nvidia/           #   Chamadas de tradução e imagem à NVIDIA API
│   ├── epub/             #   Leitura/parse de EPUB e .txt
│   └── crypto/           #   Criptografia das chaves dos usuários em repouso
├── supabase/
│   └── migrations/       # SQL versionado (começando por 0001_init.sql)
├── scripts/              # Scripts de apoio (seed local, manutenção, checks)
├── tests/                # Testes automatizados
├── docs/
│   └── IMPLANTACAO.md    # Passo a passo para colocar no ar
├── public/               # Ícones do PWA, manifest, imagens estáticas
├── .env.example          # Modelo das variáveis de ambiente (sem segredos)
└── README.md             # Este arquivo
```

> A estrutura acima é a **esperada/planejada**. Nem toda pasta precisa
> existir desde o primeiro commit; crie conforme o código for entrando,
> mantendo essa organização.

## Como rodar localmente

Pré-requisitos: Node.js LTS e npm instalados. Para funcionalidades completas
(login, banco, fila, tradução), também é preciso um projeto Supabase e um
Redis — ver [`docs/IMPLANTACAO.md`](docs/IMPLANTACAO.md). Sem isso, o site
sobe, mas mostra estados vazios / “configuração pendente” (ver abaixo).

```bash
# 1) Instalar dependências
npm install

# 2) Criar o arquivo de ambiente local a partir do modelo
cp .env.example .env.local
#    Edite .env.local e preencha os valores (nunca commite esse arquivo)

# 3) Rodar o site em desenvolvimento
npm run dev
#    Abra o endereço que o terminal mostrar (geralmente http://localhost:3000)

# 4) Rodar os testes
npm test

# 5) Build de produção (conferir se compila antes de publicar)
npm run build

# 6) Rodar o worker da fila (terminal separado; exige REDIS_URL válido)
npm run worker
```

O worker é quem executa tradução e geração de imagens em segundo plano.
Sem ele rodando (ou sem Redis), os pedidos de tradução ficam na fila e não
avançam — o site em si continua navegável.

## Estado honesto do projeto

- **Sem Supabase configurado** (variáveis vazias/ausentes), o site **não
  inventa conteúdo**: ele mostra estados vazios e avisos de “configuração
  pendente”. Não há obras, usuários ou números falsos de demonstração.
- Da mesma forma, sem Redis/worker, tradução e imagens não processam; sem
  chave NVIDIA do usuário, não há tradução — cada pessoa usa a própria
  chave, com o limite da própria conta NVIDIA.
- Este repositório é a base do site público/PWA. Funcionalidades entram de
  forma incremental; confira o que já existe no código antes de assumir que
  uma tela/fluxo está pronto.

## O que falta para ir ao ar

Resumo — o passo a passo completo está em
[`docs/IMPLANTACAO.md`](docs/IMPLANTACAO.md):

1. Criar o projeto no Supabase, aplicar
   `supabase/migrations/0001_init.sql`, criar os buckets `covers` e
   `chapter-images` e ativar o Auth por e-mail/senha.
2. Provisionar um Redis (ex.: Upstash) e um lugar para rodar o worker como
   processo contínuo (Railway/Render/VPS — não a Vercel).
3. Publicar o site (ex.: Vercel) com todas as variáveis de ambiente
   preenchidas, incluindo `CREDENTIALS_MASTER_KEY` gerada com segurança.
4. Comprar e apontar o domínio próprio (DNS + HTTPS).
5. Escrever e publicar Termos de Uso, Política de Privacidade e regras de
   direitos autorais/denúncia; definir a política da categoria +18.
6. Testar de ponta a ponta com pelo menos 2 contas reais e com uma chave
   NVIDIA própria (sem compartilhar a chave em chat).
7. Configurar backup do banco e do Storage e um plano de restauração.

## Direitos autorais

Só podem ser publicadas obras próprias, licenciadas, autorizadas ou em
domínio público. Quem importa é responsável por ter esse direito. O site
deve oferecer canal de denúncia/remoção e agir sobre notificações válidas.
Não use este projeto para distribuir obra protegida sem autorização.
