-- Comunidade: recados gerais dos leitores (aba Comunidade do site).
create table public.community_posts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index community_posts_created_idx
  on public.community_posts (created_at desc);

alter table public.community_posts enable row level security;

create policy community_posts_select_public
  on public.community_posts for select
  to anon, authenticated
  using (public.is_admin() or not is_deleted);

create policy community_posts_insert_own
  on public.community_posts for insert
  to authenticated
  with check (user_id = auth.uid() or public.is_admin());

create policy community_posts_update_own_or_admin
  on public.community_posts for update
  to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check (user_id = auth.uid() or public.is_admin());

create policy community_posts_delete_own_or_admin
  on public.community_posts for delete
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

grant select on public.community_posts to anon, authenticated;
grant insert (user_id, body) on public.community_posts to authenticated;
grant update (body, is_deleted) on public.community_posts to authenticated;
grant delete on public.community_posts to authenticated;
