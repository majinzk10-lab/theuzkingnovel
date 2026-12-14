# Implantação do TheuzKingNovel — passo a passo para colocar no ar

Guia em português para o dono do projeto (Matheus) publicar o site público
do TheuzKingNovel: uma plataforma de leitura gratuita e tradução comunitária
de novels **somente** próprias, licenciadas, autorizadas ou em domínio
público, com tradução e imagens via NVIDIA API usando a chave de cada
usuário.

Visão geral das peças que precisam existir em produção:

| Peça | Para quê | Onde roda (sugestão) |
| --- | --- | --- |
| Site (Next.js PWA) | Páginas, leitor, login, importação | Vercel |
| Banco + Auth + arquivos | Obras, capítulos, contas, capas/imagens | Supabase |
| Redis | Fila de tradução/imagens (BullMQ) | Upstash ou similar |
| Worker | Executa tradução e imagens em segundo plano | Railway / Render / VPS |
| Domínio | Endereço próprio com HTTPS | Registrador + DNS |

> **Regras de segurança que valem para todo o guia**
>
> - Nunca cole segredo (chave `service_role`, `CREDENTIALS_MASTER_KEY`,
>   senha do Redis, chave NVIDIA) em chat, issue, print ou commit.
> - Segredo só entra em: `.env.local` na sua máquina (fora do Git) e nos
>   painéis oficiais dos provedores (Vercel, serviço do worker, Supabase).
> - A chave NVIDIA é **de cada usuário**. Nem o dono precisa compartilhar a
>   própria chave com ninguém para o site funcionar.
> - Preços e limites de planos mudam: confira sempre nos sites oficiais
>   antes de decidir. Este guia não fixa valores.

---

## 1) Supabase: projeto, banco, buckets e login

O Supabase cuida de três coisas: banco Postgres, autenticação por
e-mail/senha e armazenamento de arquivos (Storage).

### 1.1 Criar o projeto

1. Crie uma conta em <https://supabase.com> (se ainda não tiver) e faça login.
2. Clique em **New project** e escolha:
   - **Organization**: a sua (crie uma se for a primeira vez).
   - **Name**: algo como `theuzkingnovel` (ou `theuzkingnovel-prod`).
   - **Database password**: gere uma senha forte e **guarde num cofre de
     senhas**. Ela não vai para o `.env` do site no uso normal, mas você
     pode precisar dela para acesso direto ao banco/backup.
   - **Region**: escolha a mais próxima do público principal (ex.: uma
     região na América do Sul, se disponível no seu plano), para o site
     responder mais rápido no Brasil.
3. Aguarde o projeto terminar de provisionar (pode levar alguns minutos).

### 1.2 Pegar as chaves do projeto

1. No painel do projeto, vá em **Settings → API**.
2. Anote (no seu cofre de senhas, não em chat):
   - **Project URL** → vira `NEXT_PUBLIC_SUPABASE_URL`.
   - Chave **`anon` / public** → vira `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - Chave **`service_role`** → vira `SUPABASE_SERVICE_ROLE_KEY`.
     ⚠️ Essa última ignora as regras de segurança do banco (RLS) e tem
     acesso total. Ela só pode existir no servidor/worker.

### 1.3 Aplicar a migration inicial

O esquema do banco (tabelas, índices e políticas de segurança RLS) fica
versionado no repositório, começando por
`supabase/migrations/0001_init.sql`.

**Opção C — integração com o GitHub (recomendada, sem copiar SQL):**

1. No painel do Supabase, abra **Project Settings → Integrations**.
2. Em **GitHub Integration**, clique em **Authorize GitHub** e autorize.
3. Escolha o repositório do TheuzKingNovel e deixe **Working directory**
   como `.` (a raiz, onde fica a pasta `supabase/`).
4. Ative **Deploy to production**, com a branch de produção `main`, e
   clique em **Enable integration**.
5. A cada envio para a `main`, o Supabase aplica as migrations novas que
   ainda não foram aplicadas. Confira em **Table Editor** se as tabelas
   apareceram e em **Storage** se os buckets foram criados.

**Opção A — pelo painel (manual):**

1. No painel do Supabase, abra **SQL Editor**.
2. Abra o arquivo `supabase/migrations/0001_init.sql` do repositório, copie
   **todo** o conteúdo e cole no editor.
3. Clique em **Run** e confira se terminou sem erro.
4. Se der erro, **não** saia rodando pedaços soltos: leia a mensagem,
   corrija a causa (ex.: extensão faltando, objeto já criado numa tentativa
   anterior) e rode de novo de forma consciente. Anote o que foi aplicado.

**Opção B — pela CLI do Supabase (melhor para repetir em outros ambientes):**

1. Instale a CLI seguindo a documentação oficial do Supabase.
2. Faça login (`supabase login`), vincule o projeto
   (`supabase link --project-ref <ref-do-projeto>`) e aplique as migrations
   (`supabase db push`), conforme a documentação oficial vigente.
3. Confira no painel (**Table Editor**) se as tabelas apareceram.

> Aplique migrations sempre **na ordem** (`0001`, depois `0002`, …) e nunca
> edite uma migration já aplicada em produção: crie uma nova para corrigir.

### 1.4 Criar os buckets de Storage

O site guarda arquivos gerados/enviados em dois buckets:

| Bucket | Conteúdo |
| --- | --- |
| `covers` | Capas das obras (enviadas ou geradas por IA) |
| `chapter-images` | Ilustrações geradas dos capítulos |

1. No painel, vá em **Storage → New bucket** e crie `covers`.
2. Repita e crie `chapter-images`.
3. Defina a visibilidade conforme o desenho do projeto:
   - Capas e imagens de capítulo são exibidas para leitores, então o caminho
     usual é **leitura pública** dos arquivos, com **escrita restrita** ao
     servidor (via `service_role`) e/ou a usuários autenticados conforme as
     políticas (policies) do Storage.
   - Não libere escrita pública/anônima: ninguém de fora pode subir arquivo
     direto no bucket.
4. Se a migration `0001_init.sql` já criar buckets/políticas, confira no
   painel se eles existem e estão como esperado, em vez de duplicar.

### 1.5 Ativar Auth por e-mail/senha

1. No painel, vá em **Authentication** e confira se o provedor
   **Email** está ativado (login com e-mail + senha, conta individual por
   pessoa).
2. Em **Authentication → URL Configuration** (nome pode variar):
   - **Site URL**: a URL pública final do site (ex.:
     `https://seu-dominio.com.br`). Enquanto não houver domínio, use a URL
     temporária da Vercel e **atualize depois**.
   - **Redirect URLs**: adicione as URLs de retorno usadas pelo site
     (confirmação de e-mail, recuperação de senha), incluindo a de
     desenvolvimento local (`http://localhost:3000/...`) se for testar
     localmente com o mesmo projeto.
3. Decida e configure:
   - **Confirmação de e-mail** ao criar conta (recomendado para site
     público; exige que o envio de e-mail funcione — teste de verdade).
   - **Recuperação de senha** por e-mail (fluxo “esqueci minha senha”).
   - Se necessário, um provedor de e-mail próprio (SMTP) para não cair nos
     limites do envio padrão — confira os limites atuais na documentação
     oficial do Supabase.
4. Teste criando uma conta de verdade e confirmando o e-mail recebido.

---

## 2) Redis + worker: a fila de tradução e imagens

Tradução e geração de imagens são trabalhos demorados e em sequência
(capítulo a capítulo, até o limite da API do usuário). Eles **não** rodam
dentro da requisição da página: vão para uma fila (**BullMQ**) sobre
**Redis**, e um **worker** — processo separado e contínuo — consome a fila
em segundo plano. É isso que permite navegar/ler enquanto a obra traduz.

### 2.1 Provisionar o Redis

1. Crie uma conta num provedor de Redis gerenciado (ex.: **Upstash**) ou
   prepare um Redis numa VPS sua.
2. Crie um banco/instância Redis, de preferência em região próxima do
   worker e do Supabase.
3. Copie a **URL de conexão** no formato
   `redis://usuario:senha@host:porta` ou `rediss://...` (com TLS — prefira
   TLS quando o provedor oferecer). Essa URL vira a variável `REDIS_URL`.
   ⚠️ Ela contém senha: trate como segredo.
4. Confira os limites do plano (comandos/mês, conexões, memória) no site
   oficial do provedor: fila de tradução gera muitas operações, então um
   plano gratuito pode acabar rápido com uso real.

### 2.2 Onde rodar o worker (importante)

- O worker é iniciado com `npm run worker` e precisa ficar **rodando sem
  parar**, esperando jobs da fila.
- **A Vercel não serve para isso**: ela roda funções serverless de vida
  curta por requisição; não mantém um processo contínuo consumindo fila.
  Publicar “só na Vercel” deixa o site no ar, mas a tradução nunca anda.
- Opções típicas para o worker:
  - **GitHub Actions (gratuito, opção atual)**: o workflow
    `.github/workflows/tradutor.yml` acorda a cada 30 minutos, confere a
    fila no banco e, havendo capítulos, roda `npm run drain` traduzindo um
    depois do outro por até ~25 minutos. Não precisa de Redis nem de
    serviço ligado 24h; o preço é a tradução poder levar alguns minutos
    para começar. Segredos necessários no GitHub (Settings → Secrets and
    variables → Actions): `NEXT_PUBLIC_SUPABASE_URL`,
    `SUPABASE_SERVICE_ROLE_KEY` e `CREDENTIALS_MASTER_KEY` (a mesma da
    Vercel — guarde-a num cofre, ela não pode ser lida de volta dos
    painéis). Dá para disparar na mão em Actions → Tradutor → Run workflow.
  - **Railway** ou **Render** (serviço do tipo “worker/background” a partir
    do mesmo repositório, comando de start `npm run worker`), para a
    tradução começar na hora;
  - **VPS** própria (ex.: uma máquina pequena rodando o processo com um
    gerenciador como `systemd` ou PM2, com reinício automático);
  - Outro provedor de containers/processos contínuos equivalente.
- O worker precisa das **mesmas variáveis de servidor** do site
  (`SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIALS_MASTER_KEY`, `REDIS_URL`,
  modelos NVIDIA etc.) — cadastre-as no painel do serviço do worker, nunca
  no código.
- Garanta **reinício automático** em caso de queda e veja os logs pelo menos
  nas primeiras semanas. Se o worker cair, os jobs ficam esperando na fila
  (não somem), mas nada traduz até ele voltar.
- Comece com **1 instância** de worker. Só aumente a concorrência/instâncias
  depois de observar limite da NVIDIA, do Redis e do banco — paralelismo
  demais pode estourar o limite da API do usuário e gerar erros em massa.

### 2.3 Como conferir se está funcionando

1. Suba o worker e veja nos logs que ele conectou no Redis e está aguardando
   jobs (sem erro de autenticação/conexão).
2. No site, com uma conta de teste e uma chave NVIDIA própria cadastrada,
   peça a tradução de um capítulo curto de uma obra de teste.
3. Acompanhe: job entra na fila → worker processa → capítulo traduzido (com
   imagens embutidas) aparece salvo para todos → aviso aparece uma vez na
   tela, com X para fechar.

---

## 3) Deploy do site na Vercel

1. Suba o código para um repositório Git (ex.: GitHub) **sem** `.env.local`
   nem nenhum segredo. Confira o `.gitignore` antes do primeiro push.
2. Crie conta em <https://vercel.com> e clique em **Add New → Project**,
   importando o repositório.
3. A Vercel detecta Next.js automaticamente. Confira:
   - **Framework Preset**: Next.js.
   - **Build Command**: o padrão (`npm run build`) — ou o que o
     `package.json` definir.
   - **Root Directory**: a raiz do projeto (onde está o `package.json`).
4. Em **Environment Variables**, cadastre **todas** as variáveis da seção 5
   (ambiente **Production**; se quiser, valores separados para **Preview**).
   Variável faltando = funcionalidade quebrada ou “configuração pendente”.
   Os nomes públicos são sensíveis a maiúsculas: cadastre exatamente como na
   seção 5 (ex.: `NEXT_PUBLIC_SUPABASE_URL`, nunca em minúsculas). As
   variáveis só do servidor também são aceitas em minúsculas pelo código,
   mas o padrão continua sendo maiúsculas. No Supabase atual,
   a **publishable key** (`sb_publishable_...`) entra em
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` e a **secret key** (`sb_secret_...`) em
   `SUPABASE_SERVICE_ROLE_KEY`. Depois de cadastrar ou corrigir variáveis,
   faça um novo deploy a partir do GitHub para elas entrarem no build.
   Se o cadastro responder **“Invalid API key”**, o valor de
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` não bate com o projeto: copie de novo a
   publishable key em **Supabase → Settings → API Keys** (só a chave,
   começando com `sb_publishable_`, sem aspas nem texto junto), corrija o
   valor na Vercel e faça um novo deploy. Se responder **“Forbidden use of
   secret API key in browser”**, a secret key foi parar na variável
   pública: corrija `NEXT_PUBLIC_SUPABASE_ANON_KEY` com a publishable key,
   gere uma secret nova para `SUPABASE_SERVICE_ROLE_KEY`, apague a secret
   antiga no Supabase e faça um novo deploy.
5. Clique em **Deploy** e aguarde o build. Se falhar, leia o log do build:
   erro de TypeScript, variável ausente e import quebrado são as causas
   mais comuns.
6. Abra a URL temporária gerada (algo como `seu-projeto.vercel.app`) e teste
   o básico: página inicial, criar conta, entrar, pesquisar, biblioteca.
7. Volte ao Supabase (seção 1.5) e ajuste **Site URL / Redirect URLs** para
   a URL real, e confira `NEXT_PUBLIC_SITE_URL` na Vercel. Sem isso, links
   de confirmação/recuperação de senha apontam para o lugar errado.
8. Lembre: **o worker não vai para a Vercel** (seção 2.2). Site na Vercel +
   worker em Railway/Render/VPS + Redis + Supabase = conjunto completo.

> Cada push na branch principal tende a gerar novo deploy na Vercel.
> Antes de publicar mudança grande, rode `npm test` e `npm run build`
> localmente.

---

## 4) Domínio próprio

1. **Escolha e compre o domínio** num registrador (ex.: Registro.br para
   `.com.br`, ou outro registrador para `.com` etc.). Confira preço de
   registro **e de renovação** no site oficial do registrador antes de
   pagar, e ative a renovação automática se fizer sentido para você.
2. Na Vercel, abra o projeto → **Settings → Domains** e adicione o domínio
   (e a variante com `www`, se quiser as duas).
3. A Vercel mostra os registros DNS necessários (tipicamente um registro
   `A` para o domínio raiz e/ou `CNAME` para `www`). Cadastre **exatamente**
   esses registros no painel DNS do registrador/provedor de DNS.
4. Aguarde a propagação do DNS (pode levar de minutos a algumas horas) e
   confira no painel da Vercel se o domínio ficou **válido**.
5. **HTTPS**: a Vercel emite e renova o certificado automaticamente para
   domínios apontados corretamente. Confira abrindo
   `https://seu-dominio.com.br` sem aviso de certificado.
6. Depois que o domínio estiver no ar, atualize **tudo** que guarda a URL
   antiga:
   - `NEXT_PUBLIC_SITE_URL` na Vercel (e redeploy, se necessário);
   - **Site URL / Redirect URLs** no Supabase Auth;
   - Qualquer link divulgado (redes sociais, descrição do site).

---

## 5) Variáveis de ambiente, uma a uma

Modelo completo e comentado: [`.env.example`](../.env.example) na raiz do
repositório. Localmente, copie para `.env.local`; em produção, cadastre nos
painéis da Vercel (site) **e** do serviço do worker (as de servidor).

| Variável | O que é | Onde pegar / como gerar | Pública? |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL do projeto Supabase | Supabase → Settings → API → Project URL | Sim (navegador) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Chave pública (`anon`) do Supabase; segurança vem do RLS | Supabase → Settings → API | Sim (navegador) |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave total do banco, ignora RLS | Supabase → Settings → API → `service_role` | **Não — segredo máximo, só servidor/worker** |
| `CREDENTIALS_MASTER_KEY` | Criptografa as chaves NVIDIA dos usuários em repouso | Gerar: `openssl rand -base64 32` (base64 de 32 bytes) | **Não — segredo, só servidor/worker** |
| `REDIS_URL` | Conexão do Redis da fila BullMQ (contém senha) | Painel do provedor de Redis (ex.: Upstash) | **Não — segredo, só servidor/worker** |
| `NEXT_PUBLIC_SITE_URL` | URL pública do site, sem barra final | Você define (local: `http://localhost:3000`) | Sim (navegador) |
| `NVIDIA_TRANSLATION_MODEL` | Id do modelo NVIDIA de tradução | Catálogo oficial da NVIDIA; padrão no `.env.example` | Não é segredo, mas fica no servidor |
| `NVIDIA_IMAGE_MODEL` | Id do modelo NVIDIA de imagens | Catálogo oficial da NVIDIA; padrão no `.env.example` | Não é segredo, mas fica no servidor |

Cuidados específicos:

- **`CREDENTIALS_MASTER_KEY`**: gere uma única vez, guarde num cofre de
  senhas e faça backup seguro fora do repositório. Se ela for trocada ou
  perdida, as chaves NVIDIA já salvas pelos usuários não poderão ser lidas
  (todos teriam de recadastrar). Site e worker precisam usar **a mesma**
  chave.
- **Não existe variável de “chave NVIDIA do site”**: cada usuário cadastra a
  própria chave na conta dele. Nunca peça a chave de um usuário por chat ou
  e-mail.
- **Modelos NVIDIA**: os ids padrão estão no `.env.example`
  (`nvidia/nemotron-3.5-lightning-30b-a3b` para tradução e
  `black-forest-labs/flux.2-klein-4b` para imagens). Se a NVIDIA renomear ou
  descontinuar um modelo, confira o id atual no catálogo oficial
  (build.nvidia.com / documentação da NVIDIA API) e ajuste a variável — sem
  mexer no código e sem inventar id.
- Mudou variável na Vercel? Faça **redeploy** para valer. Mudou no worker?
  **Reinicie** o serviço do worker.

---

## 6) Backup do banco e do Storage

Site público sem backup é site que um dia perde tudo. Planeje antes do
lançamento, não depois do primeiro susto.

### Banco (Postgres no Supabase)

1. Confira no painel/documentação oficial do Supabase o que o seu plano
   oferece de **backup automático** e **point-in-time recovery**, e qual é a
   retenção. Planos gratuitos costumam ter limites bem menores — verifique
   as condições atuais na fonte oficial.
2. Além do backup do provedor, mantenha uma rotina própria de exportação
   lógica (ex.: `pg_dump` com a connection string do projeto, guardada como
   segredo) em local fora do Supabase, com retenção definida (ex.: diário
   por alguns dias + semanal por algumas semanas — ajuste ao seu risco).
3. Guarde junto, de forma segura: as migrations do repositório (já estão no
   Git) e a lista de configurações do painel (Auth, buckets, políticas),
   para conseguir recriar o ambiente do zero.

### Storage (capas e imagens)

1. Os buckets `covers` e `chapter-images` também precisam de cópia: baixe/
   sincronize os arquivos periodicamente para um armazenamento seu (disco,
   outro provedor de objetos etc.) usando a API/CLI oficial do Supabase.
2. Imagem gerada por IA custa API do usuário para refazer — e pode não sair
   igual. Trate o Storage como dado valioso, não como cache descartável.

### Segredos e restauração

1. Faça backup seguro (cofre de senhas) de: senha do banco,
   `SUPABASE_SERVICE_ROLE_KEY`, `CREDENTIALS_MASTER_KEY` e `REDIS_URL`.
   Sem a `CREDENTIALS_MASTER_KEY`, nem restaurando o banco as chaves dos
   usuários voltam a ser legíveis.
2. **Teste a restauração** pelo menos uma vez num ambiente separado
   (restaurar dump, reaplicar migrations, subir arquivos). Backup que nunca
   foi restaurado é só uma esperança.
3. Anote num lugar acessível: onde estão os backups, de quando são e os
   passos de restauração, para não depender de memória na emergência.

---

## 7) Checklist pré-lançamento

Marque item a item antes de divulgar o site:

### Conteúdo, direitos e regras

- [ ] **Termos de Uso** publicados, em pt-BR, dizendo claramente que só
      podem ser importadas obras próprias, licenciadas, autorizadas ou em
      domínio público — e que quem importa responde por isso.
- [ ] **Política de Privacidade** publicada: quais dados são coletados
      (conta, e-mail, biblioteca, chave NVIDIA criptografada), para quê, e
      como pedir exclusão.
- [ ] **Canal de denúncia/remoção** funcionando (e-mail ou formulário) e um
      compromisso de agir sobre notificação válida de direitos autorais.
      Defina quem lê as denúncias e em quanto tempo responde.
- [ ] **Categoria +18** separada/enquadrada, com aviso claro e regra de
      idade definida nos termos. Confira se provedores usados (hospedagem,
      e-mail, IA) permitem esse tipo de conteúdo nas condições deles.
- [ ] **Guia do usuário** no site explicando e exemplificando: criar conta,
      importar EPUB/`.txt`, cadastrar a própria chave NVIDIA, traduzir,
      biblioteca/continuar lendo, categorias e ranking.
- [ ] Nenhuma obra de teste protegida publicada “só para encher o site”.
      Sem conteúdo real, o site mostra estado vazio — sem dados falsos.

### Testes de ponta a ponta

- [ ] Testar com **pelo menos 2 contas** reais e separadas: uma importa e
      traduz; a outra só lê e confere se o capítulo traduzido e as imagens
      já aparecem salvos, sem precisar gerar de novo.
- [ ] Testar tradução com uma **chave NVIDIA própria**, cadastrada pela tela
      do site — **sem compartilhar a chave no chat** (nem com o
      desenvolvedor/IA). Conferir: tradução substitui o original, segue em
      sequência, imagens vêm embutidas no mesmo ato, avisos aparecem uma
      vez com X para fechar.
- [ ] Testar importação **EPUB** (com e sem capa/sinopse) e **`.txt`**.
- [ ] Testar criar conta, confirmar e-mail, recuperar senha, sair e entrar
      de novo — no domínio final, com HTTPS.
- [ ] Testar no celular (PWA): instalar, barra inferior (Início, Biblioteca,
      Pesquisar, Adicionar), menu de três pontinhos (Ajustes, Tradução),
      continuar de onde parou.
- [ ] Testar o que acontece **sem** chave NVIDIA, com chave inválida e com
      limite da API esgotado: mensagem clara, sem travar o site.
- [ ] Derrubar/reiniciar o worker uma vez e confirmar que ele volta e a
      fila continua de onde parou.

### Segurança e operação

- [ ] Nenhum segredo no Git (conferir histórico, não só o estado atual) e
      `.env.local` no `.gitignore`.
- [ ] RLS ativado nas tabelas e políticas do Storage sem escrita pública.
- [ ] `CREDENTIALS_MASTER_KEY` gerada, guardada em cofre e com backup.
- [ ] Backup do banco e do Storage configurado **e restauração testada**
      (seção 6).
- [ ] Logs do site (Vercel) e do worker acessíveis; você sabe onde olhar
      quando algo falhar.
- [ ] Domínio, HTTPS, `NEXT_PUBLIC_SITE_URL` e URLs do Supabase Auth todos
      apontando para o endereço final.

---

## 8) Custos prováveis (sem números inventados)

Este guia **não fixa preços**: valores e limites mudam com frequência e
dependem de plano, região e uso. Confira sempre nos sites oficiais antes de
assinar qualquer coisa. O que esperar, em termos de categorias de custo:

| Item | Como costuma ser cobrado | Observação |
| --- | --- | --- |
| Domínio | Valor anual de registro + renovação | Confira registro **e** renovação; `.com.br` e `.com` têm preços diferentes |
| Vercel (site) | Plano gratuito existe, com limites; planos pagos por uso/assento | Confira limites de banda, builds e uso comercial nas condições oficiais |
| Supabase (banco/Auth/Storage) | Plano gratuito existe, com limites de banco, armazenamento, e-mails e pausa por inatividade; pagos ampliam limites e backup | Storage de imagens cresce rápido; backup/PITR pode exigir plano pago |
| Redis (ex.: Upstash) | Gratuito com limite de comandos; depois, por uso | Fila de tradução consome muitos comandos — monitore desde o início |
| Worker (Railway/Render/VPS) | Processo contínuo 24h: geralmente é o item que **não** fica gratuito por muito tempo | Compare “serviço worker” gerenciado × VPS pequena, incluindo seu tempo de manutenção |
| E-mail transacional (se usar SMTP próprio) | Gratuito até certo volume; depois por envio | Necessário se o envio padrão do Supabase não der conta |
| NVIDIA API | **Custo/limite de cada usuário**, na conta dele | O site não paga a tradução dos usuários; cada um usa a própria chave e o próprio limite |

Estratégia sensata: comece nos planos gratuitos para validar, monitore os
limites (banco, storage, comandos Redis, banda) e só suba de plano quando um
limite real aparecer. O primeiro gasto quase certo é o **domínio**; o
segundo, o **worker** rodando 24h.

---

## 9) Contas e decisões que só o dono (Matheus) pode fazer

Ninguém — nem desenvolvedor, nem IA — deve fazer isto por você, porque
envolve seus dados, seu dinheiro e sua responsabilidade legal:

**Contas para criar (com seu e-mail e suas senhas, guardadas no seu cofre):**

1. Conta no **Supabase** e criação do projeto de produção (incl. senha do
   banco).
2. Conta no provedor de **Redis** (ex.: Upstash) e criação da instância.
3. Conta onde o **worker** vai rodar (**Railway**, **Render** ou **VPS**) e
   criação do serviço.
4. Conta na **Vercel** (ou hospedagem escolhida) e conexão com o repositório.
5. Conta no **registrador de domínio** e compra do domínio.
6. Conta na **NVIDIA** para obter a **sua** chave de API de teste/uso —
   cadastrada só pela tela do site, nunca compartilhada em chat.
7. Conta de **e-mail do projeto** (para denúncias, contato e, se for o caso,
   SMTP transacional).
8. Repositório Git do projeto sob a sua conta/organização.

**Decisões e responsabilidades só suas:**

9. Escolher o **nome/domínio** final e pagar registro/renovações.
10. Gerar e guardar a **`CREDENTIALS_MASTER_KEY`** e os demais segredos;
    decidir quem mais, se alguém, tem acesso a eles.
11. Aprovar **Termos de Uso**, **Política de Privacidade**, regra de
    **direitos autorais/denúncia** e a política da **categoria +18**
    (idade mínima, avisos, moderação). Se possível, revise com um advogado.
12. Decidir o que entra no catálogo inicial — só obra própria, licenciada,
    autorizada ou domínio público — e responder por denúncias de remoção.
13. Escolher planos pagos quando os limites gratuitos acabarem e arcar com
    os custos recorrentes (domínio, worker, eventuais planos).
14. Definir rotina de **backup** e conferir, de tempos em tempos, que ela
    está rodando — e que a restauração funciona.
15. Decidir o momento de **divulgar** o site e onde (redes sociais,
    comunidades), depois do checklist da seção 7 completo.

Com essas contas criadas e decisões tomadas, o restante (código, migrations,
configuração guiada e testes) pode ser feito com ajuda — sempre sem você
precisar entregar senha ou chave para ninguém.
