-- =============================================================================
-- TheuzKingNovel — 0001_init.sql
-- Schema inicial PostgreSQL/Supabase (somente novels, pt-BR).
--
-- Pré-requisitos: projeto Supabase (schemas auth e storage existentes) e
-- PostgreSQL 15+ (padrão atual do Supabase). Aplique uma única vez, via
-- SQL Editor ou `supabase db push`. Esta migration NÃO é idempotente:
-- se ela falhar no meio, corrija a causa antes de reaplicar (o Supabase
-- executa a migration em transação, então uma falha desfaz tudo).
--
-- Princípios de segurança:
--   * RLS habilitado em TODAS as tabelas de public.
--   * Novels/capítulos publicados e NÃO +18: leitura pública (anon).
--   * Conteúdo +18: só usuário autenticado com is_adult_confirmed = true
--     (além do dono e de admins).
--   * api_credentials guarda SOMENTE a chave NVIDIA criptografada pela
--     aplicação (servidor/Edge Function). Nunca grave a chave em texto puro.
--     A coluna encrypted_key nem sequer é selecionável por anon/authenticated
--     (privilégio de coluna revogado); só o backend com service_role a lê.
--   * Tradução roda no backend (service_role): é ele quem atualiza capítulos,
--     gera imagens, registra contributions e avança translation_jobs.
--     O cliente apenas enfileira jobs e lê o resultado.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Extensões
-- -----------------------------------------------------------------------------
create extension if not exists pgcrypto;   -- gen_random_uuid()
create extension if not exists pg_trgm;    -- busca por título/autor (ILIKE)

-- -----------------------------------------------------------------------------
-- Função utilitária: updated_at automático
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- =============================================================================
-- Tabelas
-- =============================================================================

-- -----------------------------------------------------------------------------
-- profiles — 1:1 com auth.users; criado automaticamente no cadastro (trigger
-- no fim deste arquivo). role nunca vem de metadados do cadastro.
-- -----------------------------------------------------------------------------
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  username           text not null unique
                       check (username ~ '^[a-z0-9_]{3,30}$'),
  display_name       text check (display_name is null or char_length(display_name) between 1 and 80),
  avatar_url         text,
  role               text not null default 'reader'
                       check (role in ('reader', 'contributor', 'supporter', 'admin')),
  is_adult_confirmed boolean not null default false,
  adult_confirmed_at timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- novels — somente obras próprias, licenciadas, autorizadas ou em domínio
-- público. rights_type/rights_declaration são obrigatórios e a obra só pode
-- ser publicada com uma declaração de direitos minimamente descrita.
-- -----------------------------------------------------------------------------
create table public.novels (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           uuid not null references public.profiles (id) on delete cascade,
  title              text not null check (char_length(btrim(title)) between 1 and 300),
  author             text check (author is null or char_length(author) <= 200),
  synopsis           text,
  cover_url          text,
  genres             text[] not null default '{}',
  original_language  text not null default 'en'
                       check (char_length(original_language) between 2 and 10),
  status             text not null default 'ongoing'
                       check (status in ('ongoing', 'completed', 'hiatus', 'cancelled')),
  is_adult           boolean not null default false,
  rights_type        text not null
                       check (rights_type in ('own', 'licensed', 'authorized', 'public_domain')),
  rights_declaration text not null
                       check (char_length(btrim(rights_declaration)) >= 10),
  source_format      text not null default 'manual'
                       check (source_format in ('epub', 'txt', 'manual')),
  published          boolean not null default false,
  published_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- chapters — original_text é substituído na leitura por translated_text
-- quando is_translated. Capítulo só é público com published_at <= now()
-- E a novel publicada (ver policies). translated_with guarda provedor/modelo,
-- ex.: 'nvidia:<modelo>'. char_count é mantido por trigger.
-- -----------------------------------------------------------------------------
create table public.chapters (
  id              uuid primary key default gen_random_uuid(),
  novel_id        uuid not null references public.novels (id) on delete cascade,
  number          integer not null check (number > 0),
  title           text check (title is null or char_length(title) <= 300),
  original_text   text not null default '',
  translated_text text,
  language_status text not null default 'original'
                    check (language_status in (
                      'original', 'queued', 'translating', 'translated',
                      'awaiting_review', 'published', 'failed'
                    )),
  is_translated   boolean not null default false,
  translated_by   uuid references public.profiles (id) on delete set null,
  translated_with text,
  char_count      integer not null default 0 check (char_count >= 0),
  published_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (novel_id, number),
  -- Permite FKs compostas (chapter_id, novel_id) nas tabelas filhas,
  -- garantindo que o capítulo pertence mesmo à novel informada.
  unique (id, novel_id),
  check (not is_translated or translated_text is not null),
  check (not is_translated or translated_with is not null),
  check (language_status not in ('translated', 'published') or is_translated)
);

-- -----------------------------------------------------------------------------
-- chapter_images — imagens geradas junto da primeira tradução e embutidas no
-- texto (paragraph_index = posição do parágrafo). Unique por parágrafo evita
-- gerar/pagar a mesma imagem duas vezes; todos leem a mesma imagem salva.
-- Arquivos ficam no bucket PRIVADO chapter-images (URLs assinadas).
-- -----------------------------------------------------------------------------
create table public.chapter_images (
  id              uuid primary key default gen_random_uuid(),
  chapter_id      uuid not null references public.chapters (id) on delete cascade,
  paragraph_index integer not null check (paragraph_index >= 0),
  image_url       text not null,
  prompt          text,
  model           text,
  created_at      timestamptz not null default now(),
  unique (chapter_id, paragraph_index)
);

-- -----------------------------------------------------------------------------
-- favorites / reading_history / bookmarks — dados privados do leitor.
-- -----------------------------------------------------------------------------
create table public.favorites (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  novel_id   uuid not null references public.novels (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, novel_id)
);

create table public.reading_history (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  novel_id   uuid not null references public.novels (id) on delete cascade,
  chapter_id uuid,
  position   integer not null default 0 check (position >= 0),
  progress   numeric(5, 2) not null default 0 check (progress between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, novel_id),
  foreign key (chapter_id, novel_id)
    references public.chapters (id, novel_id) on delete set null (chapter_id)
);

create table public.bookmarks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  novel_id   uuid not null references public.novels (id) on delete cascade,
  chapter_id uuid,
  position   integer not null default 0 check (position >= 0),
  note       text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (user_id, chapter_id, position),
  foreign key (chapter_id, novel_id)
    references public.chapters (id, novel_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- comments — em uma novel e, opcionalmente, em um capítulo dela.
-- status é moderação: só admin/backend altera (trigger de guarda).
-- -----------------------------------------------------------------------------
create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  novel_id   uuid not null references public.novels (id) on delete cascade,
  chapter_id uuid,
  parent_id  uuid references public.comments (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 5000),
  status     text not null default 'visible'
               check (status in ('visible', 'pending', 'flagged', 'removed')),
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (chapter_id, novel_id)
    references public.chapters (id, novel_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- ratings — nota 1..5, uma por usuário/novel.
-- -----------------------------------------------------------------------------
create table public.ratings (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  novel_id   uuid not null references public.novels (id) on delete cascade,
  score      smallint not null check (score between 1 and 5),
  review     text check (review is null or char_length(review) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, novel_id)
);

-- -----------------------------------------------------------------------------
-- api_credentials — chave NVIDIA do usuário, SOMENTE criptografada.
-- A criptografia/descriptografia acontece no servidor (Edge Function) com um
-- segredo fora do banco (ver README). key_hint é só um lembrete visual
-- (ex.: '••••a1b2'), nunca a chave. O check abaixo barra o formato típico da
-- chave em texto puro ('nvapi-...') como última linha de defesa.
-- daily_limit = teto de capítulos traduzidos por dia com esta chave.
-- Backend só usa a chave se consent = true e revoked_at is null.
-- -----------------------------------------------------------------------------
create table public.api_credentials (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  provider      text not null default 'nvidia' check (provider = 'nvidia'),
  encrypted_key text not null
                  check (char_length(encrypted_key) >= 32)
                  check (encrypted_key not ilike 'nvapi-%'),
  key_hint      text check (key_hint is null or char_length(key_hint) <= 12),
  consent       boolean not null default false,
  daily_limit   integer not null default 100 check (daily_limit between 1 and 1000),
  revoked_at    timestamptz,
  last_used_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, provider)
);

-- -----------------------------------------------------------------------------
-- translation_jobs — fila de tradução em segundo plano. O cliente enfileira
-- (status 'queued'); o worker (service_role) processa e avança o status.
-- O índice parcial único impede dois jobs ativos para o mesmo capítulo.
-- -----------------------------------------------------------------------------
create table public.translation_jobs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  novel_id    uuid not null references public.novels (id) on delete cascade,
  chapter_id  uuid not null,
  status      text not null default 'queued'
                check (status in (
                  'queued', 'processing', 'paused', 'failed',
                  'completed', 'awaiting_review', 'published'
                )),
  attempts    integer not null default 0 check (attempts between 0 and 10),
  priority    integer not null default 0,
  error       text,
  started_at  timestamptz,
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  foreign key (chapter_id, novel_id)
    references public.chapters (id, novel_id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- contributions — registro (feito pelo backend) do que cada usuário doou/
-- traduziu. Contrato para as views de ranking/créditos:
--   * kind='translation': 1 linha por capítulo traduzido com a API do
--     usuário, chapters_count=1 e chars_count = caracteres traduzidos.
--     É isso que alimenta chapters_translated/chars_translated/créditos.
--   * kind='api_donation': evento de doação de API (conta em donations_count;
--     NÃO some capítulos/caracteres aqui para não duplicar).
--   * image_generation/cover_generation: apenas histórico.
-- -----------------------------------------------------------------------------
create table public.contributions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  kind           text not null
                   check (kind in ('translation', 'api_donation',
                                   'image_generation', 'cover_generation')),
  chapters_count integer not null default 0 check (chapters_count >= 0),
  chars_count    integer not null default 0 check (chars_count >= 0),
  novel_id       uuid references public.novels (id) on delete set null,
  chapter_id     uuid,
  created_at     timestamptz not null default now(),
  foreign key (chapter_id, novel_id)
    references public.chapters (id, novel_id) on delete set null (chapter_id),
  check (chapter_id is null or novel_id is not null)
);

-- -----------------------------------------------------------------------------
-- notifications — criadas pelo backend/admin; usuário lê e marca como lida.
-- -----------------------------------------------------------------------------
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  type       text not null check (char_length(type) between 1 and 50),
  title      text not null check (char_length(title) between 1 and 200),
  body       text,
  data       jsonb not null default '{}'::jsonb,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- reports — denúncias de moderação. target_id é genérico (sem FK) para o
-- registro sobreviver à remoção do conteúdo denunciado.
-- -----------------------------------------------------------------------------
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  target_type text not null
                check (target_type in ('novel', 'chapter', 'comment', 'profile')),
  target_id   uuid not null,
  reason      text not null check (char_length(btrim(reason)) between 3 and 200),
  details     text check (details is null or char_length(details) <= 2000),
  status      text not null default 'open'
                check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  resolved_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- audit_logs — trilha de auditoria imutável: sem policy de update/delete
-- (nem para admin via API; só service_role/SQL direto mexe, se um dia precisar).
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null check (char_length(action) between 1 and 100),
  entity_type text not null check (char_length(entity_type) between 1 and 50),
  entity_id   uuid,
  metadata    jsonb not null default '{}'::jsonb,
  ip          inet,
  created_at  timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- glossaries — termos fixos de tradução por novel (nomes, títulos etc.).
-- Unicidade case-insensitive via índice em lower(term) (ver índices).
-- -----------------------------------------------------------------------------
create table public.glossaries (
  id          uuid primary key default gen_random_uuid(),
  novel_id    uuid not null references public.novels (id) on delete cascade,
  term        text not null check (char_length(btrim(term)) between 1 and 200),
  translation text not null check (char_length(btrim(translation)) between 1 and 200),
  note        text check (note is null or char_length(note) <= 500),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- =============================================================================
-- Índices
-- =============================================================================
create index novels_public_idx
  on public.novels (published, is_adult, created_at desc);
create index novels_owner_idx on public.novels (owner_id);
create index novels_genres_idx on public.novels using gin (genres);
create index novels_title_trgm_idx on public.novels using gin (title gin_trgm_ops);
create index novels_author_trgm_idx on public.novels using gin (author gin_trgm_ops);

create index chapters_translated_by_idx on public.chapters (translated_by);
create index chapters_published_idx on public.chapters (novel_id, published_at);

create index chapter_images_chapter_idx on public.chapter_images (chapter_id);

create index favorites_novel_idx on public.favorites (novel_id);
create index reading_history_user_idx on public.reading_history (user_id, updated_at desc);
create index bookmarks_user_idx on public.bookmarks (user_id, created_at desc);

create index comments_novel_idx on public.comments (novel_id, created_at desc);
create index comments_chapter_idx on public.comments (chapter_id, created_at desc);
create index comments_user_idx on public.comments (user_id);
create index comments_parent_idx on public.comments (parent_id);

create index ratings_novel_idx on public.ratings (novel_id);

create index translation_jobs_queue_idx
  on public.translation_jobs (status, priority desc, created_at);
create index translation_jobs_user_idx
  on public.translation_jobs (user_id, created_at desc);
create index translation_jobs_novel_idx on public.translation_jobs (novel_id);
-- No máximo um job ativo (queued/processing) por capítulo:
create unique index translation_jobs_one_active_per_chapter_idx
  on public.translation_jobs (chapter_id)
  where status in ('queued', 'processing');

create index contributions_user_kind_idx
  on public.contributions (user_id, kind, created_at desc);
create index contributions_novel_idx on public.contributions (novel_id, kind);

create index notifications_user_unread_idx
  on public.notifications (user_id, created_at desc) where read_at is null;

create index reports_status_idx on public.reports (status, created_at desc);
create index reports_target_idx on public.reports (target_type, target_id);

create index audit_logs_entity_idx
  on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create unique index glossaries_novel_term_lower_idx
  on public.glossaries (novel_id, lower(term));

-- =============================================================================
-- Funções auxiliares (SECURITY DEFINER para não cair em recursão de RLS).
-- search_path fixo sempre. auth.uid() continua vindo do JWT de quem chama.
-- =============================================================================
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.current_user_is_adult()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_adult_confirmed
  );
$$;

-- Dono da novel ou admin (pode gerenciar rascunhos, capítulos etc.).
create or replace function public.can_manage_novel(p_novel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.novels n
    where n.id = p_novel_id and n.owner_id = auth.uid()
  );
$$;

-- Regra central de leitura de novel:
-- dono/admin sempre; demais só se publicada e (não +18 ou maior confirmado).
create or replace function public.can_read_novel(p_novel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.novels n
    where n.id = p_novel_id
      and (
        public.is_admin()
        or n.owner_id = auth.uid()
        or (
          n.published
          and (not n.is_adult or public.current_user_is_adult())
        )
      )
  );
$$;

-- Capítulo: dono/admin sempre; demais só se publicado (published_at) e a
-- novel for legível pela regra acima.
create or replace function public.can_read_chapter(p_chapter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.chapters c
    join public.novels n on n.id = c.novel_id
    where c.id = p_chapter_id
      and (
        public.is_admin()
        or n.owner_id = auth.uid()
        or (
          c.published_at is not null
          and c.published_at <= now()
          and n.published
          and (not n.is_adult or public.current_user_is_adult())
        )
      )
  );
$$;

create or replace function public.chapter_belongs_to_novel(
  p_chapter_id uuid,
  p_novel_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.chapters c
    where c.id = p_chapter_id and c.novel_id = p_novel_id
  );
$$;

-- =============================================================================
-- Triggers
-- =============================================================================

-- updated_at automático
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger novels_set_updated_at
  before update on public.novels
  for each row execute function public.set_updated_at();
create trigger chapters_set_updated_at
  before update on public.chapters
  for each row execute function public.set_updated_at();
create trigger reading_history_set_updated_at
  before update on public.reading_history
  for each row execute function public.set_updated_at();
create trigger comments_set_updated_at
  before update on public.comments
  for each row execute function public.set_updated_at();
create trigger ratings_set_updated_at
  before update on public.ratings
  for each row execute function public.set_updated_at();
create trigger api_credentials_set_updated_at
  before update on public.api_credentials
  for each row execute function public.set_updated_at();
create trigger translation_jobs_set_updated_at
  before update on public.translation_jobs
  for each row execute function public.set_updated_at();
create trigger reports_set_updated_at
  before update on public.reports
  for each row execute function public.set_updated_at();
create trigger glossaries_set_updated_at
  before update on public.glossaries
  for each row execute function public.set_updated_at();

-- novels.published_at acompanha a primeira publicação
create or replace function public.set_novel_published_at()
returns trigger
language plpgsql
as $$
begin
  if new.published and not old.published and new.published_at is null then
    new.published_at := now();
  end if;
  return new;
end;
$$;

create trigger novels_set_published_at
  before update of published on public.novels
  for each row execute function public.set_novel_published_at();

-- chapters.char_count = tamanho do texto exibido (traduzido, se houver)
create or replace function public.set_chapter_char_count()
returns trigger
language plpgsql
as $$
begin
  new.char_count := char_length(coalesce(new.translated_text, new.original_text, ''));
  return new;
end;
$$;

create trigger chapters_set_char_count
  before insert or update of original_text, translated_text on public.chapters
  for each row execute function public.set_chapter_char_count();

-- profiles: registra quando a maioridade foi confirmada e impede que um
-- usuário comum altere o próprio role (admin e backend/SQL direto podem).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_adult_confirmed and not old.is_adult_confirmed then
    new.adult_confirmed_at := now();
  elsif not new.is_adult_confirmed then
    new.adult_confirmed_at := null;
  end if;

  if new.role is distinct from old.role
     and current_user in ('anon', 'authenticated')
     and not public.is_admin() then
    raise exception 'Somente administradores podem alterar o role de um perfil.';
  end if;

  return new;
end;
$$;

create trigger profiles_guard_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- comments: status de moderação só muda por admin/backend.
create or replace function public.guard_comment_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status is distinct from old.status
     and current_user in ('anon', 'authenticated')
     and not public.is_admin() then
    raise exception 'Somente administradores podem alterar o status de moderação.';
  end if;
  return new;
end;
$$;

create trigger comments_guard_update
  before update on public.comments
  for each row execute function public.guard_comment_update();

-- translation_jobs: usuário comum só pausa/retoma/re-enfileira o próprio job;
-- avanços de processamento são do worker (service_role) ou de admin.
-- Também não pode trocar dono/novel/capítulo nem mexer em attempts/error.
create or replace function public.guard_translation_job_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') or public.is_admin() then
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.novel_id is distinct from old.novel_id
     or new.chapter_id is distinct from old.chapter_id
     or new.attempts is distinct from old.attempts
     or new.priority is distinct from old.priority
     or new.error is distinct from old.error
     or new.started_at is distinct from old.started_at
     or new.finished_at is distinct from old.finished_at then
    raise exception 'Estes campos do job de tradução são gerenciados pelo sistema.';
  end if;

  if new.status is distinct from old.status
     and not (
       (old.status in ('queued', 'processing') and new.status = 'paused')
       or (old.status in ('paused', 'failed') and new.status = 'queued')
     ) then
    raise exception 'Transição de status não permitida para o usuário: % -> %',
      old.status, new.status;
  end if;

  return new;
end;
$$;

create trigger translation_jobs_guard_update
  before update on public.translation_jobs
  for each row execute function public.guard_translation_job_update();

-- -----------------------------------------------------------------------------
-- Cadastro: cria o profile automaticamente a partir de auth.users.
-- username vem de raw_user_meta_data->>'username' (sanitizado); se faltar ou
-- já existir, gera um único a partir do id. role e is_adult_confirmed NUNCA
-- vêm dos metadados: começam 'reader'/false e mudam pelos fluxos próprios.
-- -----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_username text;
  v_base     text;
  v_suffix   integer := 0;
begin
  v_base := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'username', ''),
    '[^a-zA-Z0-9_]', '_', 'g'
  ));
  if char_length(v_base) < 3 then
    v_base := 'user_' || substr(replace(new.id::text, '-', ''), 1, 8);
  end if;
  v_base := substr(v_base, 1, 30);
  v_username := v_base;

  while exists (select 1 from public.profiles p where p.username = v_username) loop
    v_suffix := v_suffix + 1;
    v_username := substr(v_base, 1, 30 - char_length(v_suffix::text) - 1)
                  || '_' || v_suffix::text;
  end loop;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    v_username,
    nullif(btrim(coalesce(
      new.raw_user_meta_data ->> 'display_name',
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      ''
    )), '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles         enable row level security;
alter table public.novels           enable row level security;
alter table public.chapters         enable row level security;
alter table public.chapter_images   enable row level security;
alter table public.favorites        enable row level security;
alter table public.reading_history  enable row level security;
alter table public.bookmarks        enable row level security;
alter table public.comments         enable row level security;
alter table public.ratings          enable row level security;
alter table public.api_credentials  enable row level security;
alter table public.translation_jobs enable row level security;
alter table public.contributions    enable row level security;
alter table public.notifications    enable row level security;
alter table public.reports          enable row level security;
alter table public.audit_logs       enable row level security;
alter table public.glossaries       enable row level security;

-- -----------------------------------------------------------------------------
-- profiles: leitura pública apenas das colunas seguras (ver grants de coluna);
-- cada um edita o próprio perfil; admin tudo (role via admin/backend).
-- -----------------------------------------------------------------------------
create policy profiles_select_public
  on public.profiles for select
  to anon, authenticated
  using (true);

create policy profiles_insert_own
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid() or public.is_admin());

create policy profiles_update_own_or_admin
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

create policy profiles_delete_own_or_admin
  on public.profiles for delete
  to authenticated
  using (id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- novels
-- -----------------------------------------------------------------------------
create policy novels_select_readable
  on public.novels for select
  to anon, authenticated
  using (public.can_read_novel(id));

create policy novels_insert_own_or_admin
  on public.novels for insert
  to authenticated
  with check (owner_id = auth.uid() or public.is_admin());

create policy novels_update_owner_or_admin
  on public.novels for update
  to authenticated
  using (owner_id = auth.uid() or public.is_admin())
  with check (owner_id = auth.uid() or public.is_admin());

create policy novels_delete_owner_or_admin
  on public.novels for delete
  to authenticated
  using (owner_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- chapters: escrita direta só do dono da novel/admin. O worker de tradução
-- escreve via service_role (bypassa RLS) em nome de quem doou a API.
-- -----------------------------------------------------------------------------
create policy chapters_select_readable
  on public.chapters for select
  to anon, authenticated
  using (public.can_read_chapter(id));

create policy chapters_insert_owner_or_admin
  on public.chapters for insert
  to authenticated
  with check (public.can_manage_novel(novel_id));

create policy chapters_update_owner_or_admin
  on public.chapters for update
  to authenticated
  using (public.can_manage_novel(novel_id))
  with check (public.can_manage_novel(novel_id));

create policy chapters_delete_owner_or_admin
  on public.chapters for delete
  to authenticated
  using (public.can_manage_novel(novel_id));

-- -----------------------------------------------------------------------------
-- chapter_images: leitura segue a do capítulo; escrita do dono/admin/backend.
-- -----------------------------------------------------------------------------
create policy chapter_images_select_readable
  on public.chapter_images for select
  to anon, authenticated
  using (public.can_read_chapter(chapter_id));

create policy chapter_images_insert_owner_or_admin
  on public.chapter_images for insert
  to authenticated
  with check (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and public.can_manage_novel(c.novel_id)
  ));

create policy chapter_images_update_owner_or_admin
  on public.chapter_images for update
  to authenticated
  using (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and public.can_manage_novel(c.novel_id)
  ))
  with check (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and public.can_manage_novel(c.novel_id)
  ));

create policy chapter_images_delete_owner_or_admin
  on public.chapter_images for delete
  to authenticated
  using (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and public.can_manage_novel(c.novel_id)
  ));

-- -----------------------------------------------------------------------------
-- favorites / reading_history / bookmarks: estritamente privados.
-- Inserir exige poder ler a novel (logo, favoritar +18 exige maioridade
-- confirmada); histórico/bookmark também exigem capítulo da mesma novel.
-- -----------------------------------------------------------------------------
create policy favorites_select_own_or_admin
  on public.favorites for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy favorites_insert_own
  on public.favorites for insert
  to authenticated
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy favorites_update_own_or_admin
  on public.favorites for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy favorites_delete_own_or_admin
  on public.favorites for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy reading_history_select_own_or_admin
  on public.reading_history for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy reading_history_insert_own
  on public.reading_history for insert
  to authenticated
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy reading_history_update_own_or_admin
  on public.reading_history for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy reading_history_delete_own_or_admin
  on public.reading_history for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy bookmarks_select_own_or_admin
  on public.bookmarks for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy bookmarks_insert_own
  on public.bookmarks for insert
  to authenticated
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy bookmarks_update_own_or_admin
  on public.bookmarks for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy bookmarks_delete_own_or_admin
  on public.bookmarks for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- comments: visíveis para quem pode ler a novel/capítulo; autor vê os
-- próprios mesmo pendentes/removidos; admin vê tudo.
-- -----------------------------------------------------------------------------
create policy comments_select_readable
  on public.comments for select
  to anon, authenticated
  using (
    public.is_admin()
    or user_id = auth.uid()
    or (
      status = 'visible'
      and not is_deleted
      and public.can_read_novel(novel_id)
      and (chapter_id is null or public.can_read_chapter(chapter_id))
    )
  );

create policy comments_insert_own
  on public.comments for insert
  to authenticated
  with check (
    (
      user_id = auth.uid()
      and status = 'visible'
      and public.can_read_novel(novel_id)
      and (
        chapter_id is null
        or (
          public.chapter_belongs_to_novel(chapter_id, novel_id)
          and public.can_read_chapter(chapter_id)
        )
      )
    )
    or public.is_admin()
  );

create policy comments_update_own_or_admin
  on public.comments for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy comments_delete_own_or_admin
  on public.comments for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- ratings: leitura de quem pode ler a novel (protege +18); escrita do autor.
-- -----------------------------------------------------------------------------
create policy ratings_select_readable
  on public.ratings for select
  to anon, authenticated
  using (
    public.is_admin()
    or user_id = auth.uid()
    or public.can_read_novel(novel_id)
  );

create policy ratings_insert_own
  on public.ratings for insert
  to authenticated
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy ratings_update_own_or_admin
  on public.ratings for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (
    (user_id = auth.uid() and public.can_read_novel(novel_id))
    or public.is_admin()
  );

create policy ratings_delete_own_or_admin
  on public.ratings for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- api_credentials: SOMENTE o próprio usuário (e admin, para suporte).
-- anon não tem policy nem grant. Mesmo o dono/admin NÃO consegue SELECT da
-- coluna encrypted_key pela API (privilégio de coluna revogado nos grants);
-- só o backend com service_role lê o valor criptografado para descriptografar.
-- -----------------------------------------------------------------------------
create policy api_credentials_select_own_or_admin
  on public.api_credentials for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy api_credentials_insert_own_or_admin
  on public.api_credentials for insert
  to authenticated
  with check (user_id = auth.uid() or public.is_admin());

create policy api_credentials_update_own_or_admin
  on public.api_credentials for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy api_credentials_delete_own_or_admin
  on public.api_credentials for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- translation_jobs: usuário enfileira para novel/capítulo que pode ler
-- (+18 exige maioridade confirmada) sempre como 'queued'; acompanha/pausa/
-- retoma os próprios; worker/admin fazem o resto.
-- -----------------------------------------------------------------------------
create policy translation_jobs_select_own_or_admin
  on public.translation_jobs for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy translation_jobs_insert_own
  on public.translation_jobs for insert
  to authenticated
  with check (
    (
      user_id = auth.uid()
      and status = 'queued'
      and attempts = 0
      and priority = 0
      and error is null
      and started_at is null
      and finished_at is null
      and public.can_read_novel(novel_id)
      and public.chapter_belongs_to_novel(chapter_id, novel_id)
      and (
        public.can_read_chapter(chapter_id)
        or public.can_manage_novel(novel_id)
      )
    )
    or public.is_admin()
  );

create policy translation_jobs_update_own_or_admin
  on public.translation_jobs for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy translation_jobs_delete_own_or_admin
  on public.translation_jobs for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- contributions: usuário lê as próprias; escrita só admin/backend, para
-- ninguém inflar o próprio ranking. Público vê só os agregados das views.
-- -----------------------------------------------------------------------------
create policy contributions_select_own_or_admin
  on public.contributions for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy contributions_insert_admin
  on public.contributions for insert
  to authenticated
  with check (public.is_admin());

create policy contributions_update_admin
  on public.contributions for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy contributions_delete_admin
  on public.contributions for delete
  to authenticated
  using (public.is_admin());

-- -----------------------------------------------------------------------------
-- notifications: dono lê/marca lida/apaga; criação só admin/backend.
-- -----------------------------------------------------------------------------
create policy notifications_select_own_or_admin
  on public.notifications for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy notifications_insert_admin
  on public.notifications for insert
  to authenticated
  with check (public.is_admin());

create policy notifications_update_own_or_admin
  on public.notifications for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy notifications_delete_own_or_admin
  on public.notifications for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- -----------------------------------------------------------------------------
-- reports: denunciante acompanha as próprias; moderação é do admin.
-- -----------------------------------------------------------------------------
create policy reports_select_own_or_admin
  on public.reports for select
  to authenticated
  using (reporter_id = auth.uid() or public.is_admin());

create policy reports_insert_own
  on public.reports for insert
  to authenticated
  with check (
    (reporter_id = auth.uid() and status = 'open'
      and resolved_by is null and resolved_at is null)
    or public.is_admin()
  );

create policy reports_update_admin
  on public.reports for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy reports_delete_admin
  on public.reports for delete
  to authenticated
  using (public.is_admin());

-- -----------------------------------------------------------------------------
-- audit_logs: só admin lê/registra pela API; sem update/delete (imutável).
-- -----------------------------------------------------------------------------
create policy audit_logs_select_admin
  on public.audit_logs for select
  to authenticated
  using (public.is_admin());

create policy audit_logs_insert_admin
  on public.audit_logs for insert
  to authenticated
  with check (public.is_admin());

-- -----------------------------------------------------------------------------
-- glossaries: leitura segue a novel; escrita do dono/admin.
-- -----------------------------------------------------------------------------
create policy glossaries_select_readable
  on public.glossaries for select
  to anon, authenticated
  using (public.can_read_novel(novel_id));

create policy glossaries_insert_owner_or_admin
  on public.glossaries for insert
  to authenticated
  with check (public.can_manage_novel(novel_id));

create policy glossaries_update_owner_or_admin
  on public.glossaries for update
  to authenticated
  using (public.can_manage_novel(novel_id))
  with check (public.can_manage_novel(novel_id));

create policy glossaries_delete_owner_or_admin
  on public.glossaries for delete
  to authenticated
  using (public.can_manage_novel(novel_id));

-- =============================================================================
-- Views públicas (agregados; security_invoker=false de propósito para o
-- público ver os números sem acesso às linhas de contributions).
-- =============================================================================

-- Ranking de doadores de API: só números (+ username). Ordene no cliente:
--   select * from public.api_donor_ranking
--   order by chapters_translated desc, chars_translated desc limit 50;
create view public.api_donor_ranking
with (security_invoker = false) as
select
  p.id as user_id,
  p.username,
  coalesce(sum(c.chapters_count) filter (where c.kind = 'translation'), 0)::bigint
    as chapters_translated,
  coalesce(sum(c.chars_count) filter (where c.kind = 'translation'), 0)::bigint
    as chars_translated,
  count(distinct c.novel_id) filter (where c.kind = 'translation')::bigint
    as novels_count,
  count(c.id) filter (where c.kind = 'api_donation')::bigint
    as donations_count
from public.profiles p
join public.contributions c on c.user_id = p.id
where c.kind in ('translation', 'api_donation')
group by p.id, p.username
having
  coalesce(sum(c.chapters_count) filter (where c.kind = 'translation'), 0) > 0
  or count(c.id) filter (where c.kind = 'api_donation') > 0;

-- Créditos de tradução por obra (exibir abaixo da descrição da novel).
-- Obras +18/não publicadas só aparecem para quem pode lê-las.
create view public.novel_translation_credits
with (security_invoker = false) as
select
  c.novel_id,
  p.id as user_id,
  p.username,
  coalesce(sum(c.chapters_count), 0)::bigint as chapters_count,
  coalesce(sum(c.chars_count), 0)::bigint as chars_count
from public.contributions c
join public.profiles p on p.id = c.user_id
join public.novels n on n.id = c.novel_id
where c.kind = 'translation'
  and public.can_read_novel(n.id)
group by c.novel_id, p.id, p.username;

-- Perfil completo do próprio usuário (inclui is_adult_confirmed, que não é
-- selecionável direto em profiles para não expor o dado de terceiros).
create view public.my_profile
with (security_invoker = false) as
select
  id, username, display_name, avatar_url, role,
  is_adult_confirmed, adult_confirmed_at, created_at, updated_at
from public.profiles
where id = auth.uid();

-- =============================================================================
-- Grants (privilégios). RLS decide QUAIS LINHAS; grants decidem QUAIS
-- TABELAS/COLUNAS cada papel pode tocar. Começamos do zero.
-- =============================================================================
revoke all on all tables in schema public from anon, authenticated;

grant usage on schema public to anon, authenticated;

-- Leitura pública (RLS filtra linhas, inclusive +18 e rascunhos):
grant select on
  public.novels, public.chapters, public.chapter_images,
  public.comments, public.ratings, public.glossaries
  to anon, authenticated;

-- profiles: colunas públicas apenas. is_adult_confirmed/adult_confirmed_at/
-- updated_at NÃO são selecionáveis aqui; use a view my_profile.
grant select (id, username, display_name, avatar_url, role, created_at)
  on public.profiles to anon, authenticated;
grant insert (id, username, display_name, avatar_url, is_adult_confirmed)
  on public.profiles to authenticated;
grant update (username, display_name, avatar_url, is_adult_confirmed)
  on public.profiles to authenticated;
grant delete on public.profiles to authenticated;

-- Escrita autenticada (RLS + triggers de guarda restringem):
grant insert, update, delete on
  public.novels, public.chapters, public.chapter_images,
  public.favorites, public.reading_history, public.bookmarks,
  public.ratings, public.glossaries
  to authenticated;
grant select on
  public.favorites, public.reading_history, public.bookmarks
  to authenticated;

-- comments: autor edita corpo e pode apagar (soft); status só admin/backend
-- (grant inclui status para o admin, trigger barra o usuário comum).
grant insert (user_id, novel_id, chapter_id, parent_id, body)
  on public.comments to authenticated;
grant update (body, is_deleted, status) on public.comments to authenticated;
grant delete on public.comments to authenticated;

-- api_credentials: encrypted_key é gravável pelo dono, mas NUNCA selecionável
-- por anon/authenticated (nem pelo dono, nem por admin via API).
grant select (
    id, user_id, provider, key_hint, consent, daily_limit,
    revoked_at, last_used_at, created_at, updated_at
  ) on public.api_credentials to authenticated;
grant insert (user_id, provider, encrypted_key, key_hint, consent, daily_limit)
  on public.api_credentials to authenticated;
grant update (encrypted_key, key_hint, consent, daily_limit, revoked_at)
  on public.api_credentials to authenticated;
grant delete on public.api_credentials to authenticated;

grant select, insert, update, delete on public.translation_jobs to authenticated;

-- contributions/notifications/reports/audit_logs: grants largos, RLS estreita
-- (escrita de contributions/notifications/audit é admin/backend).
grant select, insert, update, delete on public.contributions to authenticated;
grant select, insert, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.reports to authenticated;
grant select, insert on public.audit_logs to authenticated;

-- Views:
grant select on public.api_donor_ranking, public.novel_translation_credits
  to anon, authenticated;
grant select on public.my_profile to authenticated;

-- Funções usadas nas policies precisam de EXECUTE para quem avalia a policy:
grant execute on function public.is_admin() to anon, authenticated;
grant execute on function public.current_user_is_adult() to anon, authenticated;
grant execute on function public.can_manage_novel(uuid) to anon, authenticated;
grant execute on function public.can_read_novel(uuid) to anon, authenticated;
grant execute on function public.can_read_chapter(uuid) to anon, authenticated;
grant execute on function public.chapter_belongs_to_novel(uuid, uuid)
  to anon, authenticated;

-- Funções internas: ninguém chama direto pela API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
revoke execute on function public.set_novel_published_at() from public, anon, authenticated;
revoke execute on function public.set_chapter_char_count() from public, anon, authenticated;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
revoke execute on function public.guard_comment_update() from public, anon, authenticated;
revoke execute on function public.guard_translation_job_update()
  from public, anon, authenticated;

-- Backend (Edge Functions/worker) usa service_role, que bypassa RLS:
grant all on all tables in schema public to service_role;

-- =============================================================================
-- Storage: buckets e policies
--   covers         PÚBLICO  — capas (leitura livre). Capas de obras +18 devem
--                             ser seguras para exibição pública ou a obra
--                             deve usar uma capa neutra.
--                             Caminho: <owner_id>/<arquivo>
--   chapter-images PRIVADO  — imagens dos capítulos (inclusive +18). Acesso
--                             só via URL assinada, e a policy abaixo exige
--                             poder ler o capítulo. Caminho obrigatório:
--                             novels/<novel_id>/chapters/<chapter_id>/<arquivo>
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('covers', 'covers', true, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'image/avif']),
  ('chapter-images', 'chapter-images', false, 10485760,
   array['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Admin gerencia qualquer objeto (os demais buckets seguem suas policies):
drop policy if exists storage_admin_all on storage.objects;
create policy storage_admin_all
  on storage.objects for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- covers: leitura pública; escrita só na própria pasta (<owner_id>/...).
drop policy if exists covers_select_public on storage.objects;
create policy covers_select_public
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'covers');

drop policy if exists covers_insert_own_folder on storage.objects;
create policy covers_insert_own_folder
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists covers_update_own_folder on storage.objects;
create policy covers_update_own_folder
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists covers_delete_own_folder on storage.objects;
create policy covers_delete_own_folder
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'covers'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- chapter-images: leitura (para gerar URL assinada) só de quem pode ler o
-- capítulo indicado no caminho; escrita do dono da novel/admin/backend.
-- O CASE com regex evita erro de cast em caminhos fora do padrão.
drop policy if exists chapter_images_select_readable on storage.objects;
create policy chapter_images_select_readable
  on storage.objects for select
  to anon, authenticated
  using (
    case
      when bucket_id = 'chapter-images'
       and coalesce(array_length(storage.foldername(name), 1), 0) >= 4
       and (storage.foldername(name))[1] = 'novels'
       and (storage.foldername(name))[2] ~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (storage.foldername(name))[3] = 'chapters'
       and (storage.foldername(name))[4] ~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then public.can_read_chapter(((storage.foldername(name))[4])::uuid)
      else false
    end
  );

drop policy if exists chapter_images_insert_owner on storage.objects;
create policy chapter_images_insert_owner
  on storage.objects for insert
  to authenticated
  with check (
    case
      when bucket_id = 'chapter-images'
       and coalesce(array_length(storage.foldername(name), 1), 0) >= 4
       and (storage.foldername(name))[1] = 'novels'
       and (storage.foldername(name))[2] ~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (storage.foldername(name))[3] = 'chapters'
      then public.can_manage_novel(((storage.foldername(name))[2])::uuid)
      else false
    end
  );

drop policy if exists chapter_images_update_owner on storage.objects;
create policy chapter_images_update_owner
  on storage.objects for update
  to authenticated
  using (
    case
      when bucket_id = 'chapter-images'
       and coalesce(array_length(storage.foldername(name), 1), 0) >= 4
       and (storage.foldername(name))[1] = 'novels'
       and (storage.foldername(name))[2] ~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (storage.foldername(name))[3] = 'chapters'
      then public.can_manage_novel(((storage.foldername(name))[2])::uuid)
      else false
    end
  )
  with check (
    case
      when bucket_id = 'chapter-images'
       and coalesce(array_length(storage.foldername(name), 1), 0) >= 4
       and (storage.foldername(name))[1] = 'novels'
       and (storage.foldername(name))[2] ~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (storage.foldername(name))[3] = 'chapters'
      then public.can_manage_novel(((storage.foldername(name))[2])::uuid)
      else false
    end
  );

drop policy if exists chapter_images_delete_owner on storage.objects;
create policy chapter_images_delete_owner
  on storage.objects for delete
  to authenticated
  using (
    case
      when bucket_id = 'chapter-images'
       and coalesce(array_length(storage.foldername(name), 1), 0) >= 4
       and (storage.foldername(name))[1] = 'novels'
       and (storage.foldername(name))[2] ~
           '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       and (storage.foldername(name))[3] = 'chapters'
      then public.can_manage_novel(((storage.foldername(name))[2])::uuid)
      else false
    end
  );

commit;
