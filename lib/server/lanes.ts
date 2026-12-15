/**
 * Distribuição das pistas de tradução entre os capítulos.
 *
 * Sem isto, todo capítulo tentava a NVIDIA primeiro e o Gemma só
 * entrava depois de a NVIDIA esgotar as esperas (15s/30s/60s/90s no
 * Ultra e de novo no Lightning) — ou seja, a pista extra quase nunca
 * trabalhava e não acelerava nada.
 *
 * Girando o ponto de partida por capítulo, metade dos capítulos começa
 * pela NVIDIA e metade pelo Gemma, e as duas cotas gratuitas trabalham
 * em paralelo nas máquinas. Se a primeira pista falhar, as outras
 * continuam na ordem circular como reserva.
 */

export function laneStartIndex(seed: string, laneCount: number): number {
  if (laneCount <= 1) return 0;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % laneCount;
}

export function rotateLanes<T>(lanes: T[], seed: string): T[] {
  const start = laneStartIndex(seed, lanes.length);
  if (start === 0) return lanes;
  return [...lanes.slice(start), ...lanes.slice(0, start)];
}
