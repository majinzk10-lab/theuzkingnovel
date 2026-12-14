-- Chaves ilimitadas por usuário + doação para a fila da comunidade.
alter table public.api_credentials
  drop constraint if exists api_credentials_user_id_provider_key;
alter table public.api_credentials
  add column if not exists donate boolean not null default true;
comment on column public.api_credentials.donate is
  'Se true, a chave pode traduzir capítulos de outras novels na fila (doação).';
