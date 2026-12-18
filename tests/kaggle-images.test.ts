import assert from "node:assert/strict";
import test from "node:test";
import {
  kaggleEndpointHint,
  normalizeKaggleEndpoint,
} from "../lib/server/kaggle-images";

test("aceita o endereço trycloudflare do notebook", () => {
  assert.equal(
    normalizeKaggleEndpoint("https://pichunter-agrees-travelers-weeks.trycloudflare.com"),
    "https://pichunter-agrees-travelers-weeks.trycloudflare.com",
  );
  assert.equal(
    normalizeKaggleEndpoint("  pichunter-agrees-travelers-weeks.trycloudflare.com/ "),
    "https://pichunter-agrees-travelers-weeks.trycloudflare.com",
  );
});

test("recusa localhost, texto do código e outros endereços", () => {
  assert.equal(normalizeKaggleEndpoint("http://localhost:7860"), null);
  assert.equal(normalizeKaggleEndpoint("https://[a-z0-9-]+.trycloudflare.com"), null);
  assert.equal(normalizeKaggleEndpoint("https://exemplo.com"), null);
  assert.equal(normalizeKaggleEndpoint(""), null);
});

test("a máscara não revela o endereço inteiro", () => {
  const hint = kaggleEndpointHint(
    "https://pichunter-agrees-travelers-weeks.trycloudflare.com",
  );
  assert.equal(hint, "pichunter-…trycloudflare.com");
  assert.ok(!hint.includes("travelers"));
});
