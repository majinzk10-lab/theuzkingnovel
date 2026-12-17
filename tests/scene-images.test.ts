import { test } from "node:test";
import assert from "node:assert/strict";
import { parseFreeLimitRetry } from "../lib/server/pollinations";
import {
  characterNameKey,
  characterSeed,
  extractImportantScenesWith,
  importantScenePrompt,
} from "../lib/server/translation-core";

test("parseFreeLimitRetry lê os segundos do limite gratuito", () => {
  assert.equal(
    parseFreeLimitRetry(
      "Free limit reached: 1 image every 45 seconds per network. Retry after 27s",
    ),
    27,
  );
  assert.equal(parseFreeLimitRetry("erro qualquer"), null);
});

test("importantScenePrompt mantém o estilo pedido (anime 2D, não realista)", () => {
  const prompt = importantScenePrompt("adult woman smiling at a doorway, photorealistic photo", [
    { name: "Yuna", appearance: "long black hair, blue eyes, realistic skin" },
  ]);
  assert.match(prompt, /^2d anime art style/);
  assert.match(prompt, /flat cel shading/);
  assert.match(prompt, /clean lineart/);
  assert.match(prompt, /no text/);
  assert.match(prompt, /Yuna \(long black hair, blue eyes, skin\)/);
  assert.doesNotMatch(prompt, /semi-realistic|photorealistic|realistic|photo/);
});

test("extractImportantScenesWith valida índices, limita a 2 cenas e traz personagens", async () => {
  const text = ["p0", "p1", "p2", "p3"].join("\n\n");
  const chat = async () =>
    JSON.stringify({
      scenes: [
        {
          paragraphIndex: 1,
          prompt: "adult woman in a red dress at a ballroom",
          characters: ["Yuna"],
        },
        { paragraphIndex: 99, prompt: "fora do capítulo", characters: [] },
        {
          paragraphIndex: 3,
          prompt: "adult man drawing a sword in a neon street",
          characters: ["Ren"],
        },
        { paragraphIndex: 2, prompt: "terceira cena, deve cair no limite", characters: [] },
      ],
      characters: [
        { name: "Yuna", appearance: "adult woman, long black wavy hair, blue eyes" },
        { name: "Ren", appearance: "adult man, short silver hair, red eyes" },
      ],
    });
  const { scenes, characters } = await extractImportantScenesWith(chat, text, [], 2);
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0].paragraphIndex, 1);
  assert.deepEqual(scenes[0].characters, ["Yuna"]);
  assert.equal(scenes[1].paragraphIndex, 3);
  assert.equal(characters.length, 2);
  assert.equal(characters[0].name, "Yuna");
});

test("extractImportantScenesWith devolve vazio quando a IA não escolhe cena", async () => {
  const result = await extractImportantScenesWith(
    async () => '{"scenes":[],"characters":[]}',
    "a\n\nb",
    [],
    2,
  );
  assert.deepEqual(result, { scenes: [], characters: [] });
});

test("characterNameKey normaliza acento e caixa; seed é estável por personagem", () => {
  assert.equal(characterNameKey("  Yúna  Silva "), "yuna silva");
  assert.equal(characterSeed("obra-1", "Yuna"), characterSeed("obra-1", "yuna"));
  assert.notEqual(characterSeed("obra-1", "Yuna"), characterSeed("obra-1", "Ren"));
});

test("maxTranslationRatio libera coreano/japonês/chinês e mantém o teto do inglês", async () => {
  const { maxTranslationRatio } = await import("../lib/server/translation-core");
  assert.equal(maxTranslationRatio("ko"), 2.8);
  assert.equal(maxTranslationRatio("ja"), 2.8);
  assert.equal(maxTranslationRatio("zh"), 2.8);
  assert.equal(maxTranslationRatio("en"), 1.6);
  assert.equal(maxTranslationRatio(null), 1.6);
});
