-- Revisão de obras: só o admin publica direto; os demais usuários
-- enviam a obra e ela aguarda aprovação (published=false até aprovar).
alter table public.novels
  add column if not exists review_status text not null default 'approved'
  check (review_status in ('pending', 'approved', 'rejected'));

-- Obras que já existem continuam aprovadas/publicadas como estão.
update public.novels set review_status = 'approved' where review_status is null;

-- Matheus (TheuzKaiser) é o admin do site.
update public.profiles
  set role = 'admin'
  where lower(username) in ('theuzking', 'theuzkaiser');
