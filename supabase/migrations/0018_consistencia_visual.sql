-- Consistência visual (pedido de Matheus em 20/12/2026): o
-- personagem trocava de rosto entre imagens e o local mudava.
-- Agora cada personagem ganha uma imagem de referência (retrato
-- oficial) reutilizada em todas as cenas, e cada local importante
-- ganha uma descrição fixa reutilizada palavra por palavra.

alter table public.novel_characters
  add column if not exists reference_image_url text;

create table if not exists public.novel_locations (
  id          uuid primary key default gen_random_uuid(),
  novel_id    uuid not null references public.novels (id) on delete cascade,
  name        text not null,
  name_key    text not null,
  description text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (novel_id, name_key)
);

create index if not exists novel_locations_novel_idx on public.novel_locations (novel_id);

alter table public.novel_locations enable row level security;

create policy novel_locations_select
  on public.novel_locations for select
  to authenticated
  using (true);

grant select on public.novel_locations to authenticated;
grant all on public.novel_locations to service_role;
