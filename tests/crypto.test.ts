import { test, before } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

before(() => {
  process.env.CREDENTIALS_MASTER_KEY = randomBytes(32).toString("base64");
});

test("criptografa e descriptografa a chave NVIDIA", async () => {
  const { encryptSecret, decryptSecret, keyHint } = await import(
    "../lib/server/crypto"
  );
  const key = "nvapi-exemplo-de-chave-para-teste-1234";
  const encrypted = encryptSecret(key);
  assert.notEqual(encrypted, key);
  assert.ok(!encrypted.includes(key));
  assert.equal(decryptSecret(encrypted), key);
  assert.equal(keyHint(key), "••••1234");
});

test("cada criptografia usa IV diferente", async () => {
  const { encryptSecret } = await import("../lib/server/crypto");
  assert.notEqual(encryptSecret("mesma-chave"), encryptSecret("mesma-chave"));
});

test("payload adulterado é recusado", async () => {
  const { encryptSecret, decryptSecret } = await import("../lib/server/crypto");
  const encrypted = encryptSecret("nvapi-teste");
  const tampered = encrypted.slice(0, -2) + "aa";
  assert.throws(() => decryptSecret(tampered));
});
