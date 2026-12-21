-- Theuz AI: trabalhos de tradução na nuvem (fanfic chinesa)
-- Tabela usada pelo app Theuz AI (theuz-ai.vercel.app) para guardar o progresso
-- e os capítulos traduzidos no servidor, para a tradução continuar mesmo com
-- o app fechado. Acesso via chave publicável (anon) restrito a esta tabela.
create table if not exists public.theuz_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source text not null default 'link',
  status text not null default 'running',
  chapters jsonb not null default '[]'::jsonb,
  results jsonb not null default '[]'::jsonb,
  glossary jsonb not null default '[]'::jsonb,
  style text not null default '',
  notes jsonb not null default '[]'::jsonb,
  next_index int not null default 0,
  next_url text not null default '',
  open_chapter jsonb,
  settings jsonb not null default '{}'::jsonb,
  error text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.theuz_ai_jobs enable row level security;

drop policy if exists "theuz_ai_jobs anon all" on public.theuz_ai_jobs;
create policy "theuz_ai_jobs anon all"
  on public.theuz_ai_jobs
  for all
  to anon
  using (true)
  with check (true);
