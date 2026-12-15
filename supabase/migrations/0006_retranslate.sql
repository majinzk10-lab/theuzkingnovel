-- 0006: retradução de capítulo já traduzido.
-- Job com retranslate=true refaz a tradução de um capítulo que já tem
-- texto publicado (ex.: tradução contaminada com conversa de IA).
-- A tradução atual continua no ar até a nova ficar pronta.
alter table public.translation_jobs
  add column if not exists retranslate boolean not null default false;
