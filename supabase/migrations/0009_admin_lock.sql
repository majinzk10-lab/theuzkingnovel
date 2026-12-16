-- Trava do admin: obra que o admin arrumou (capa, sinopse, tags,
-- traduções) só ele pode alterar. Decisão do dono do site em
-- 15/12/2026: "ninguém além de mim pode alterar a capa ou algo que
-- eu mexi".
alter table public.novels
  add column if not exists admin_locked boolean not null default false;

-- As obras atuais do admin já nascem travadas.
update public.novels n
set admin_locked = true
from public.profiles p
where p.id = n.owner_id and p.role = 'admin';

-- RLS: em obra travada, update/delete só do admin (o dono comum
-- continua lendo normalmente).
drop policy if exists novels_update_owner_or_admin on public.novels;
create policy novels_update_owner_or_admin
  on public.novels for update
  to authenticated
  using (public.is_admin() or (owner_id = auth.uid() and not admin_locked))
  with check (public.is_admin() or (owner_id = auth.uid() and not admin_locked));

drop policy if exists novels_delete_owner_or_admin on public.novels;
create policy novels_delete_owner_or_admin
  on public.novels for delete
  to authenticated
  using (public.is_admin() or (owner_id = auth.uid() and not admin_locked));
