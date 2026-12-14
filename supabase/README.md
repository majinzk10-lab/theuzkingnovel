# TheuzKingNovel — Supabase (banco de dados)

Schema inicial do TheuzKingNovel: site público, somente novels, em português
brasileiro. A migration [`migrations/0001_init.sql`](migrations/0001_init.sql)
cria todas as tabelas, índices, triggers, policies de Row Level Security
(RLS), views de ranking/créditos e os buckets de Storage.

> A migration foi escrita para um projeto **Supabase** (ela usa os schemas
> `auth` e `storage`, que não existem num PostgreSQL “puro”) com
> **PostgreSQL 15 ou mais novo**, que é o padrão atual do Supabase.

## O que a migration cria

**Tabelas (16), todas com RLS habilitado:**

| Tabela | Para quê |
| --- | --- |
| `profiles` | Perfil 1:1 com `auth.users` (`username` único, `role` reader/contributor/supporter/admin, `is_adult_confirmed`). Criado automaticamente no cadastro. |
| `novels` | Obras (só próprias, licenciadas, autorizadas ou domínio público — `rights_type` + `rights_declaration` obrigatórios), gêneros, capa, `is_adult`, `published`, origem EPUB/TXT/manual. |
| `chapters` | Capítulos com texto original e traduzido, status de tradução, quem/com o que traduziu, `char_count` automático, único por `(novel_id, number)`. |
| `chapter_images` | Imagens geradas na primeira tradução, embutidas por `paragraph_index` (única por parágrafo, para não gerar duas vezes). |
| `favorites`, `reading_history`, `bookmarks` | Biblioteca, “continuar lendo” (posição + progresso 0–100) e marcadores — privados de cada usuário. |
| `comments`, `ratings` | Comentários (com moderação) e notas de 1 a 5 (uma por usuário/obra). |
| `api_credentials` | Chave NVIDIA do usuário **somente criptografada** (ver “Segurança”). |
| `translation_jobs` | Fila de tradução em segundo plano (`queued → processing → completed/awaiting_review/published`, além de `paused`/`failed`). |
| `contributions` | Registro do que cada usuário doou/traduziu; alimenta ranking e créditos. |
| `notifications`, `reports`, `audit_logs` | Avisos ao usuário, denúncias de moderação e trilha de auditoria imutável. |
| `glossaries` | Termos fixos de tradução por obra (único por obra + termo, sem diferenciar maiúsculas). |

**Views:**

- `api_donor_ranking` — ranking de doadores de API só com números:
  `user_id`, `username`, `chapters_translated`, `chars_translated`,
  `novels_count`, `donations_count`. Ordene no cliente, por exemplo
  `order by chapters_translated desc, chars_translated desc limit 50`.
- `novel_translation_credits` — crédito de quem traduziu cada obra
  (`novel_id`, `user_id`, `username`, `chapters_count`, `chars_count`),
  para exibir abaixo da descrição. Obras +18/não publicadas só aparecem
  para quem pode lê-las.
- `my_profile` — perfil completo do próprio usuário logado (inclui
  `is_adult_confirmed`, que de propósito não é selecionável direto em
  `profiles` para não expor o dado de terceiros).

**Buckets de Storage** (criados pela própria migration):

- `covers` — **público**, até 5 MB, só imagens. Caminho: `<owner_id>/<arquivo>`.
  Como a leitura é livre, capas de obras +18 precisam ser seguras para
  exibição pública (ou usar capa neutra).
- `chapter-images` — **privado**, até 10 MB, só imagens. Caminho obrigatório:
  `novels/<novel_id>/chapters/<chapter_id>/<arquivo>`. O acesso é por URL
  assinada, e a policy só libera quem pode ler aquele capítulo (inclusive a
  regra +18). Guarde em `chapter_images.image_url` o caminho no bucket
  (ou a URL assinada gerada na hora da leitura), nunca uma URL pública.

## Como aplicar a migration

### Opção 1 — SQL Editor (mais simples)

1. Abra o projeto no [painel do Supabase](https://supabase.com/dashboard).
2. Vá em **SQL Editor → New query**.
3. Cole todo o conteúdo de `migrations/0001_init.sql` e clique em **Run**.
4. Confira em **Table Editor** se as tabelas apareceram e em
   **Storage** se os buckets `covers` e `chapter-images` foram criados.

A migration roda numa transação: se algo falhar, nada é aplicado pela
metade. Ela **não é idempotente** (foi feita para rodar uma vez, num projeto
novo); se precisar reaplicar, corrija a causa do erro antes — não rode de
novo por cima de um schema já criado.

### Opção 2 — Supabase CLI

```bash
# na raiz do projeto (onde fica a pasta supabase/)
supabase link --project-ref <ref-do-seu-projeto>
supabase db push
```

Para testar localmente antes, com Docker:

```bash
supabase start        # sobe Postgres + Auth + Storage locais
supabase db reset     # aplica as migrations do zero no banco local
```

O `db reset` local é o melhor jeito de validar a migration sem tocar no
projeto real. Nunca rode `db reset` contra o projeto de produção.

### Depois de aplicar: virar admin

O primeiro admin é promovido direto no SQL Editor (o cadastro sempre cria
`role = 'reader'`, e nenhum usuário comum consegue mudar o próprio role):

```sql
update public.profiles
set role = 'admin'
where username = 'seu_username';
```

## Variáveis de ambiente necessárias

Os nomes exatos dependem do framework do front-end (o prefixo público muda:
`NEXT_PUBLIC_` no Next.js, `VITE_` no Vite etc.). O conjunto é este:

| Variável | Onde fica | Para quê |
| --- | --- | --- |
| `SUPABASE_URL` (pública, com o prefixo do framework) | Front-end | URL do projeto Supabase. |
| `SUPABASE_ANON_KEY` (pública, com o prefixo do framework) | Front-end | Chave anônima; segura no navegador **porque** o RLS protege os dados. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Somente servidor** (Edge Functions/worker) | Acesso administrativo que ignora RLS: worker de tradução, geração de imagens, registro de contribuições/notificações. |
| `API_KEY_ENCRYPTION_SECRET` | **Somente servidor** | Segredo (ex.: 32 bytes em base64) usado para criptografar/descriptografar as chaves NVIDIA dos usuários antes de gravar em `api_credentials.encrypted_key`. |

Regras que não podem ser quebradas:

- `SUPABASE_SERVICE_ROLE_KEY` e `API_KEY_ENCRYPTION_SECRET` **nunca** vão
  para o front-end, nunca ganham prefixo público (`NEXT_PUBLIC_`/`VITE_`) e
  nunca são commitados no repositório. Quem tiver a service role ignora
  todo o RLS, inclusive a proteção +18 e a das chaves de API.
- A chave NVIDIA **não** é variável de ambiente do site: cada usuário
  informa a própria chave, que é criptografada no servidor e guardada em
  `api_credentials`. O banco nunca vê a chave em texto puro.
- Se o segredo de criptografia vazar ou for trocado sem migração, todas as
  chaves guardadas ficam ilegíveis (ou expostas, no caso de vazamento):
  guarde-o num cofre de segredos e tenha um plano de rotação
  (recriptografar as linhas com o segredo novo).

## Segurança — como o schema protege os dados

### Leitura pública e conteúdo +18

- Novel publicada e **não** +18, com capítulo publicado
  (`published_at <= now()`): qualquer pessoa lê, sem login.
- Novel **+18**: só usuário autenticado com `is_adult_confirmed = true`
  (além do dono e de admins). Isso vale para a obra, os capítulos, as
  imagens, comentários, avaliações, glossário, créditos de tradução e até
  para favoritar/avaliar/comentar/enfileirar tradução dela.
- Rascunhos (`published = false` ou capítulo sem `published_at`) só o dono
  e admins veem.
- A confirmação de maioridade é uma autodeclaração do usuário logado:
  `update profiles set is_adult_confirmed = true where id = auth.uid()`
  (o trigger registra `adult_confirmed_at`). Ela nunca vem dos metadados do
  cadastro.

### Chaves de API dos usuários (`api_credentials`)

- Só existe o provedor `nvidia` (`check provider = 'nvidia'`), uma linha por
  usuário, com `consent`, `daily_limit` (teto de capítulos/dia com aquela
  chave) e `revoked_at`.
- `encrypted_key` guarda **só o texto criptografado** gerado no servidor.
  Um `check` barra até o formato típico da chave pura (`nvapi-...`) como
  última linha de defesa, e `key_hint` guarda só um lembrete visual curto
  (ex.: `••••a1b2`).
- Pela API, **ninguém** consegue fazer `select` de `encrypted_key` — nem
  `anon`, nem o próprio dono, nem admin (o privilégio da coluna foi
  revogado; as policies ainda restringem as linhas ao dono/admin). Só o
  backend com `service_role` lê o valor para descriptografar na hora de
  traduzir. Na prática, o front-end deve selecionar só as colunas seguras:

  ```ts
  const { data } = await supabase
    .from('api_credentials')
    .select('id, provider, key_hint, consent, daily_limit, revoked_at, last_used_at')
    .eq('user_id', user.id)
    .maybeSingle()
  ```

  (`select('*')` nessa tabela retorna erro de permissão — é intencional.)
- O worker só pode usar a chave se `consent = true` e `revoked_at is null`,
  respeitando `daily_limit`, e deve atualizar `last_used_at` ao usar.
  Revogar = preencher `revoked_at` (ou apagar a linha).

### Quem escreve o quê

- **Cliente (anon/authenticated):** lê o que as policies liberam; o dono
  escreve nas próprias novels/capítulos/glossário; cada usuário escreve nos
  próprios favoritos/histórico/marcadores/comentários/avaliações; enfileira
  `translation_jobs` sempre como `queued` e só pode pausar/retomar os
  próprios jobs (trigger de guarda).
- **Backend (service_role):** processa a fila de tradução, grava
  `translated_text`/imagens, avança o status dos jobs, registra
  `contributions` e `notifications`, lê/descriptografa as chaves. Como
  `contributions` só é gravável por admin/backend, ninguém infla o próprio
  ranking.
- **Admin:** tem policy de acesso total nas tabelas (com duas exceções
  deliberadas: não lê `encrypted_key` pela API e não altera/apaga
  `audit_logs`, que é imutável). Mudança de `role` de outro usuário é feita
  por admin/backend — o trigger barra usuário comum tentando se promover.

### Contrato das contribuições (ranking e créditos)

Para os números baterem, o backend deve registrar, ao concluir a tradução
de um capítulo com a API de um usuário:

- 1 linha `kind = 'translation'` com `user_id` = dono da API usada,
  `novel_id`, `chapter_id`, `chapters_count = 1` e
  `chars_count` = caracteres traduzidos. É isso que alimenta
  `chapters_translated`, `chars_translated`, `novels_count` e os créditos
  por obra.
- Eventos de doação de API vão como `kind = 'api_donation'` e contam só em
  `donations_count` — não repita capítulos/caracteres neles, senão o
  ranking conta em dobro.
- `image_generation`/`cover_generation` são só histórico; não entram no
  ranking.

### Cuidados gerais

- **Não desabilite o RLS** nem crie policies “temporárias” abertas para
  depurar em produção; teste com `supabase db reset` local ou num projeto
  de homologação.
- Ao criar tabelas novas no futuro, lembre: habilitar RLS, criar policies e
  revisar os `grant`s — tabela nova em `public` sem isso pode ficar exposta
  ou inacessível pela API.
- Faça backup antes de migrations destrutivas (painel → Database →
  Backups) e prefira migrations novas e pequenas a editar a `0001` depois
  que ela já foi aplicada em produção.
- As imagens de capítulo são privadas de propósito: gere URLs assinadas de
  curta duração no momento da leitura. Não torne o bucket
  `chapter-images` público “para facilitar” — isso exporia imagens de obras
  +18 para qualquer pessoa com o link.
- Direitos autorais: o schema exige `rights_type` e `rights_declaration`,
  mas quem garante que a obra é própria/licenciada/autorizada/domínio
  público é o fluxo de publicação e a moderação (`reports` + `audit_logs`
  existem para isso). Mangás/manhwas não fazem parte deste schema.
