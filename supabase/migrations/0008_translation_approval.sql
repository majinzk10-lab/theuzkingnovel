-- Obras entram no ar na hora; a tradução automática é que precisa
-- de aprovação do admin. Enquanto aguarda, a leitura é pelo
-- tradutor do navegador do leitor.
alter table public.novels
  add column if not exists translation_status text not null default 'pending'
  check (translation_status in ('pending', 'approved', 'rejected'));

-- Obras que já existiam: tradução liberada e tudo publicado.
update public.novels
  set translation_status = 'approved',
      published = true,
      review_status = 'approved';
