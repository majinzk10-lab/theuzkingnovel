import { test } from "node:test";
import assert from "node:assert/strict";
import { splitTxtIntoChapters } from "../lib/txt-import";

test("detecta capítulos por títulos em português", () => {
  const raw = [
    "Capítulo 1 - O começo",
    "",
    "Era uma vez um jovem que vivia numa vila pequena perto do rio.",
    "",
    "Capítulo 2 - A viagem",
    "",
    "Na manhã seguinte, ele pegou a mochila e partiu sem olhar para trás.",
  ].join("\n");
  const result = splitTxtIntoChapters(raw);
  assert.equal(result.chapters.length, 2);
  assert.match(result.chapters[0].title, /Capítulo 1/);
  assert.match(result.chapters[1].text, /mochila/);
});

test("detecta Chapter em inglês e extrai título/autor", () => {
  const raw = [
    "Minha Novel",
    "",
    "Autor: Maria Silva",
    "",
    "Chapter 1",
    "",
    "The story begins in a small town by the sea.",
    "",
    "Chapter 2",
    "",
    "She packed her bag and left before dawn.",
  ].join("\n");
  const result = splitTxtIntoChapters(raw);
  assert.equal(result.title, "Minha Novel");
  assert.equal(result.author, "Maria Silva");
  assert.equal(result.chapters.length, 2);
});

test("sem títulos, fatia em partes por tamanho", () => {
  const paragraph = "Palavra ".repeat(200).trim();
  const raw = Array.from({ length: 10 }, () => paragraph).join("\n\n");
  const result = splitTxtIntoChapters(raw, { fallbackChunkChars: 4000 });
  assert.ok(result.chapters.length >= 2);
  assert.equal(result.chapters[0].number, 1);
});

test("texto curto vira um capítulo só", () => {
  const result = splitTxtIntoChapters("Um conto bem curto.");
  assert.equal(result.chapters.length, 1);
});

test("texto vazio não gera capítulos", () => {
  assert.equal(splitTxtIntoChapters("   ").chapters.length, 0);
});
