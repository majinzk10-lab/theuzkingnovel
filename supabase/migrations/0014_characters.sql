-- Aparência salva dos personagens (pedido de Matheus em 17/12/2026):
-- a IA de imagens reutiliza a mesma descrição visual em todas as
-- cenas da obra, para não gerar personagens aleatórios.
create table public.novel_characters (
  id          uuid primary key default gen_random_uuid(),
  novel_id    uuid not null references public.novels (id) on delete cascade,
  name        text not null,
  name_key    text not null,
  appearance  text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (novel_id, name_key)
);

create index novel_characters_novel_idx on public.novel_characters (novel_id);

alter table public.novel_characters enable row level security;

-- Leitura para usuários logados (a lista aparece na página da obra
-- para dono/admin; escrita só pelo backend com service role).
create policy novel_characters_select
  on public.novel_characters for select
  to authenticated
  using (true);

grant select on public.novel_characters to authenticated;
grant all on public.novel_characters to service_role;
