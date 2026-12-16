-- 0012: site privado — acesso só com código de indicação ou senha especial.
-- O acesso é liberado uma vez e fica salvo na conta (profiles.access_granted).

alter table public.profiles
  add column if not exists access_granted boolean not null default false;

-- Quem já é admin continua com acesso.
update public.profiles set access_granted = true where role = 'admin';

-- Só admin (ou o backend com service role) muda o acesso de uma conta.
create or replace function public.protect_access_granted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.access_granted is distinct from old.access_granted
     and auth.uid() is not null
     and not public.is_admin() then
    raise exception 'access_granted só pode ser alterado pelo admin';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_protect_access on public.profiles;
create trigger profiles_protect_access
  before update on public.profiles
  for each row execute function public.protect_access_granted();

-- Códigos de indicação (só o backend lê/escreve).
create table if not exists public.invite_codes (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  label      text,
  max_uses   integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;

-- Configurações do site (senha especial guardada como hash; só backend).
create table if not exists public.site_settings (
  key   text primary key,
  value text not null
);
alter table public.site_settings enable row level security;

-- Tentativas de ativação (limite anti-força-bruta).
create table if not exists public.access_attempts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.access_attempts enable row level security;

-- Usuário atual tem acesso ao site?
create or replace function public.has_site_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and access_granted
  );
$$;

-- Leitura de obras passa a exigir acesso liberado (dono/admin sempre).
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
          public.has_site_access()
          and n.published
          and (not n.is_adult or public.current_user_is_adult())
        )
      )
  );
$$;

-- O próprio usuário enxerga se tem acesso.
create or replace view public.my_profile
with (security_invoker = false) as
select
  id, username, display_name, avatar_url, role,
  is_adult_confirmed, adult_confirmed_at, created_at, updated_at, access_granted
from public.profiles
where id = auth.uid();
