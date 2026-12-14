import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectLanguage,
  findNonPortugueseParagraphs,
  isPortugueseParagraph,
} from "../lib/language";

test("detecta português", () => {
  const result = detectLanguage(
    "Ele olhou para ela e disse que não sabia o que fazer com o coração apertado.",
  );
  assert.equal(result.lang, "pt");
});

test("detecta inglês", () => {
  const result = detectLanguage(
    "He looked at her and said that he did not know what to do with his heart.",
  );
  assert.equal(result.lang, "en");
});

test("parágrafo em português passa na validação", () => {
  assert.equal(
    isPortugueseParagraph(
      "A jovem vestia um manto azul sobre os ombros e seus olhos brilhavam na penumbra da sala.",
    ),
    true,
  );
});

test("parágrafo em inglês reprova na validação", () => {
  assert.equal(
    isPortugueseParagraph(
      "The young woman wore a blue cloak over her shoulders and her eyes shone in the dark room.",
    ),
    false,
  );
});

test("diálogo curto legítimo não reprova", () => {
  assert.equal(isPortugueseParagraph("— Sim."), true);
  assert.equal(isPortugueseParagraph("— Não!"), true);
});

test("encontra só os parágrafos em outra língua", () => {
  const text = [
    "Ele entrou na sala e olhou para todos com um sorriso cansado no rosto.",
    "She turned to the window and watched the rain falling over the city streets.",
    "Então ela respondeu que estava tudo bem e que voltaria no dia seguinte.",
  ].join("\n\n");
  const bad = findNonPortugueseParagraphs(text);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].index, 1);
});
