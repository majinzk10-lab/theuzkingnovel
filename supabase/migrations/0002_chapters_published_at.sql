-- Correção: capítulos importados sem published_at ficavam invisíveis
-- para leitores (a regra can_read_chapter exige published_at), mesmo com
-- a obra publicada e a fila de tradução cheia. Publica os que já existem
-- em obras publicadas; importações novas já gravam published_at.
update public.chapters c
set published_at = c.created_at
from public.novels n
where n.id = c.novel_id
  and n.published
  and c.published_at is null;
