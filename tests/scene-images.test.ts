import { test } from "node:test";
import assert from "node:assert/strict";
import {
  characterNameKey,
  characterSeed,
  extractImportantScenesWith,
} from "../lib/server/translation-core";
import { animaginePrompt, hordeImageExtension } from "../lib/server/horde";

test("animaginePrompt usa tags de qualidade, cena fiel e aparência salva", () => {
  const prompt = animaginePrompt("adult woman smiling at a doorway, photorealistic photo", [
    { name: "Yuna", appearance: "long black hair, blue eyes, realistic skin" },
  ]);
  assert.match(prompt, /^masterpiece, best quality/);
  assert.match(prompt, /adult woman smiling at a doorway/);
  assert.match(prompt, /Yuna: long black hair, blue eyes, skin/);
  assert.match(prompt, /Anime illustration/);
  assert.doesNotMatch(prompt, /photorealistic|realistic|photo/);
  assert.ok(prompt.length <= 1000);
});

test("hordeImageExtension reconhece webp, jpeg e png", () => {
  const webp = Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.alloc(4),
    Buffer.from("WEBP"),
    Buffer.alloc(16),
  ]);
  assert.equal(hordeImageExtension(webp).ext, "webp");
  assert.equal(hordeImageExtension(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).ext, "jpg");
  assert.equal(
    hordeImageExtension(Buffer.from([0x89, 0x50, 0x4e, 0x47])).ext,
    "png",
  );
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
