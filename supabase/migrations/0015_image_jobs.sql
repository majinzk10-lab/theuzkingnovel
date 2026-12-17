-- IA de imagens das cenas no gerador anime especialista (AI Horde /
-- Animagine XL): fila assíncrona de gerações pendentes + provedor de
-- chave 'aihorde' (conta gratuita melhora a prioridade na fila).

alter table public.api_credentials
  drop constraint if exists api_credentials_provider_check;
alter table public.api_credentials
  add constraint api_credentials_provider_check
  check (provider in ('nvidia', 'gemini', 'aihorde'));

create table if not exists public.image_jobs (
  id uuid primary key default gen_random_uuid(),
  novel_id uuid not null references public.novels(id) on delete cascade,
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  paragraph_index int not null,
  horde_id text not null,
  prompt text not null,
  seed bigint,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  unique (chapter_id, paragraph_index)
);

alter table public.image_jobs enable row level security;
grant all on public.image_jobs to service_role;
