-- Endereço do texto (Ollama/dolphin3) do notebook Kaggle do admin,
-- usado pela tradução com a GPU dele (só admin cadastra e usa).
alter table public.api_credentials
  drop constraint if exists api_credentials_provider_check;

alter table public.api_credentials
  add constraint api_credentials_provider_check
  check (provider in ('nvidia', 'gemini', 'aihorde', 'kaggle', 'kaggle-chat'));
