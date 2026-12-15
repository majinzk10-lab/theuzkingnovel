alter table public.novels add column if not exists views_count bigint not null default 0;
alter table public.chapters add column if not exists views_count bigint not null default 0;
