-- Gemini como segundo provedor (mesmo esquema da NVIDIA): cada usuário
-- cadastra a própria chave (criptografada), escolhe o provedor ao
-- enfileirar, e ranking/crédito mostram os números separados por provedor.
-- Idempotente o quanto der: pode rodar de novo sem quebrar.

-- 1) api_credentials: liberar provider 'gemini' (antes só 'nvidia').
--    O check inline da 0001 tem nome automático; derruba qualquer check
--    da tabela que restrinja provider e recria com os dois valores.
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.api_credentials'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%provider%'
  loop
    execute format('alter table public.api_credentials drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.api_credentials
  add constraint api_credentials_provider_check
  check (provider in ('nvidia', 'gemini'));

-- Defesa extra: chave do Gemini em texto puro também não entra
-- (formato típico 'AIza...'), igual ao 'nvapi-%' da NVIDIA.
alter table public.api_credentials
  drop constraint if exists api_credentials_no_plain_gemini_key;
alter table public.api_credentials
  add constraint api_credentials_no_plain_gemini_key
  check (encrypted_key not like 'AIza%');

-- 2) translation_jobs: provedor escolhido para o job.
--    Jobs antigos ficam 'nvidia' (era o único provedor).
alter table public.translation_jobs
  add column if not exists provider text not null default 'nvidia';
alter table public.translation_jobs
  drop constraint if exists translation_jobs_provider_check;
alter table public.translation_jobs
  add constraint translation_jobs_provider_check
  check (provider in ('nvidia', 'gemini'));

-- Provedor das IMAGENS, separado do de tradução: dá para traduzir com o
-- Gemini e ilustrar com o FLUX.2-klein-4B da NVIDIA (padrão, inclusive
-- +18 — o Gemini bloqueia esse tipo de foto). Jobs antigos: 'nvidia'.
alter table public.translation_jobs
  add column if not exists image_provider text not null default 'nvidia';
alter table public.translation_jobs
  drop constraint if exists translation_jobs_image_provider_check;
alter table public.translation_jobs
  add constraint translation_jobs_image_provider_check
  check (image_provider in ('nvidia', 'gemini'));

-- 3) contributions: provedor de cada capítulo traduzido/doação,
--    para ranking e crédito separados por provedor.
alter table public.contributions
  add column if not exists provider text not null default 'nvidia';
alter table public.contributions
  drop constraint if exists contributions_provider_check;
alter table public.contributions
  add constraint contributions_provider_check
  check (provider in ('nvidia', 'gemini'));

-- Quem gerou as imagens daquele capítulo (pode ser outro provedor).
alter table public.contributions
  add column if not exists image_provider text;
alter table public.contributions
  drop constraint if exists contributions_image_provider_check;
alter table public.contributions
  add constraint contributions_image_provider_check
  check (image_provider is null or image_provider in ('nvidia', 'gemini'));

create index if not exists contributions_provider_idx
  on public.contributions (provider, kind);

-- 4) Ranking: mesmos números de sempre + quebra por provedor
--    (colunas novas no fim, create or replace é seguro).
create or replace view public.api_donor_ranking
with (security_invoker = false) as
select
  p.id as user_id,
  p.username,
  coalesce(sum(c.chapters_count) filter (where c.kind = 'translation'), 0)::bigint
    as chapters_translated,
  coalesce(sum(c.chars_count) filter (where c.kind = 'translation'), 0)::bigint
    as chars_translated,
  count(distinct c.novel_id) filter (where c.kind = 'translation')::bigint
    as novels_count,
  count(c.id) filter (where c.kind = 'api_donation')::bigint
    as donations_count,
  coalesce(sum(c.chapters_count) filter (
    where c.kind = 'translation' and c.provider = 'nvidia'), 0)::bigint
    as nvidia_chapters,
  coalesce(sum(c.chars_count) filter (
    where c.kind = 'translation' and c.provider = 'nvidia'), 0)::bigint
    as nvidia_chars,
  coalesce(sum(c.chapters_count) filter (
    where c.kind = 'translation' and c.provider = 'gemini'), 0)::bigint
    as gemini_chapters,
  coalesce(sum(c.chars_count) filter (
    where c.kind = 'translation' and c.provider = 'gemini'), 0)::bigint
    as gemini_chars
from public.profiles p
join public.contributions c on c.user_id = p.id
where c.kind in ('translation', 'api_donation')
group by p.id, p.username
having
  coalesce(sum(c.chapters_count) filter (where c.kind = 'translation'), 0) > 0
  or count(c.id) filter (where c.kind = 'api_donation') > 0;

-- 5) Créditos por obra: uma linha por usuário E provedor
--    (coluna provider no fim).
create or replace view public.novel_translation_credits
with (security_invoker = false) as
select
  c.novel_id,
  p.id as user_id,
  p.username,
  coalesce(sum(c.chapters_count), 0)::bigint as chapters_count,
  coalesce(sum(c.chars_count), 0)::bigint as chars_count,
  c.provider
from public.contributions c
join public.profiles p on p.id = c.user_id
join public.novels n on n.id = c.novel_id
where c.kind = 'translation'
  and public.can_read_novel(n.id)
group by c.novel_id, p.id, p.username, c.provider;
