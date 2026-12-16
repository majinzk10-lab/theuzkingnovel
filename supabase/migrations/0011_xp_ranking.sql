-- XP de leitura: cada capítulo lido (uma vez) vale 10 XP.
create table public.chapter_reads (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  novel_id   uuid not null references public.novels (id) on delete cascade,
  chapter_id uuid not null references public.chapters (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, chapter_id)
);

create index chapter_reads_user_idx on public.chapter_reads (user_id);
create index chapter_reads_created_idx on public.chapter_reads (created_at desc);

alter table public.chapter_reads enable row level security;

create policy chapter_reads_select_own
  on public.chapter_reads for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy chapter_reads_insert_own
  on public.chapter_reads for insert
  to authenticated
  with check (user_id = auth.uid());

grant select, insert on public.chapter_reads to authenticated;

-- Ranking público de leitores (só dados de perfil público + contagens).
create or replace function public.reader_ranking(p_limit integer default 10)
returns table (
  user_id uuid,
  username text,
  avatar_url text,
  chapters_read bigint,
  xp bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.username, p.avatar_url,
         count(cr.id) as chapters_read,
         count(cr.id) * 10 as xp
  from public.profiles p
  join public.chapter_reads cr on cr.user_id = p.id
  group by p.id, p.username, p.avatar_url
  order by chapters_read desc, p.username asc
  limit greatest(1, least(p_limit, 50));
$$;

grant execute on function public.reader_ranking(integer) to anon, authenticated;
