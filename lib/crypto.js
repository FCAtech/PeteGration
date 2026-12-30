import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

async function keyBytes() {
  const fromEnv = process.env.APP_DATA_KEY?.trim() ?? "";
  if (fromEnv !== "") {
    const buf = Buffer.from(fromEnv, "base64");
    if (buf.length !== 32) throw new Error("APP_DATA_KEY must be 32 bytes, base64-encoded.");
    return buf;
  }
  if ((process.env.CURSOR_APP_ID?.trim() ?? "") !== "") {
    throw new Error("APP_DATA_KEY is not set.");
  }
  try {
    return Buffer.from((await readFile(".data-key", "utf8")).trim(), "base64");
  } catch {
    const generated = randomBytes(32);
    await writeFile(".data-key", generated.toString("base64"), { mode: 0o600 });
    return generated;
  }
}

export async function encryptSecret(plain) {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", await keyBytes(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export async function decryptSecret(packed) {
  if (!packed) return "";
  const buf = Buffer.from(packed, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", await keyBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}
