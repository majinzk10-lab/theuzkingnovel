import { test } from "node:test";
import assert from "node:assert/strict";
import { laneStartIndex, rotateLanes } from "../lib/server/lanes";

test("rotateLanes mantém todas as pistas, só muda o ponto de partida", () => {
  const lanes = ["N1", "G1", "N2", "G2"];
  for (const seed of ["cap-1", "cap-2", "cap-3", "cap-47", "cap-84"]) {
    const rotated = rotateLanes(lanes, seed);
    assert.equal(rotated.length, lanes.length);
    assert.deepEqual([...rotated].sort(), [...lanes].sort());
  }
});

test("rotateLanes distribui o começo entre NVIDIA e Gemma", () => {
  const lanes = ["N1", "G1", "N2", "G2"];
  const starts = new Set<string>();
  for (let i = 1; i <= 40; i++) {
    starts.add(rotateLanes(lanes, `chapter-${i}`)[0]);
  }
  // Com 40 capítulos, os quatro começos possíveis aparecem:
  // metade começa pela NVIDIA, metade pelo Gemma.
  assert.equal(starts.size, 4);
});

test("laneStartIndex é estável para o mesmo capítulo", () => {
  assert.equal(laneStartIndex("abc", 4), laneStartIndex("abc", 4));
  assert.equal(laneStartIndex("abc", 1), 0);
  assert.equal(laneStartIndex("abc", 0), 0);
});
