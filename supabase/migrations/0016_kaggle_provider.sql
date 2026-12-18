-- Gerador de imagens na GPU do Kaggle do admin (18/12/2026): o
-- endereço do túnel do notebook fica guardado criptografado em
-- api_credentials com provider 'kaggle' (só o admin cadastra e só
-- o login dele usa; o endereço nunca é devolvido ao navegador).

alter table public.api_credentials
  drop constraint if exists api_credentials_provider_check;
alter table public.api_credentials
  add constraint api_credentials_provider_check
  check (provider in ('nvidia', 'gemini', 'aihorde', 'kaggle'));
