import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { serverEnv } from "../env";

/**
 * Criptografia AES-256-GCM das chaves NVIDIA dos usuários.
 * A chave-mestra vem de CREDENTIALS_MASTER_KEY (base64 de 32 bytes),
 * só no servidor. Nunca logue chave pura nem descriptografada.
 */

function masterKey(): Buffer {
  const raw = serverEnv("CREDENTIALS_MASTER_KEY");
  if (!raw) {
    throw new Error(
      "CREDENTIALS_MASTER_KEY não configurada no servidor. Gere com: openssl rand -base64 32",
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error("CREDENTIALS_MASTER_KEY deve ser base64 de exatamente 32 bytes.");
  }
  return key;
}

export function isCryptoConfigured(): boolean {
  try {
    masterKey();
    return true;
  } catch {
    return false;
  }
}

/** Retorna "iv.tag.ciphertext" em base64url. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 3) throw new Error("Credencial armazenada em formato inválido.");
  const [iv, tag, encrypted] = parts.map((p) => Buffer.from(p, "base64url"));
  const decipher = createDecipheriv("aes-256-gcm", masterKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

/** Dica segura para exibir na interface, ex.: "••••a1b2". */
export function keyHint(key: string): string {
  const tail = key.trim().slice(-4);
  return `••••${tail}`;
}
