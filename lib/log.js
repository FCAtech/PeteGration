import { randomUUID } from "node:crypto";
import { sql } from "./db.js";

const SECRET_KEYS = /^(authorization|client_secret|clientSecret|access_token|refresh_token|password|secret|importUrl|uploadUrl)$/i;

export function redact(value) {
  if (value == null) return value;
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
      .replace(/(client_secret|access_token|refresh_token)=([^&\s]+)/gi, "$1=[redacted]")
      .replace(/https:\/\/[^\s"]*upload[^\s"]*/gi, "[redacted-upload-url]");
  }
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === "object") {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = SECRET_KEYS.test(key) ? "[redacted]" : redact(item);
    }
    return out;
  }
  return value;
}

function line(label, value) {
  if (value == null || value === "") return "";
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return `${label}: ${text}`;
}

function shortenStack(stack) {
  if (!stack) return "";
  return String(stack)
    .split("\n")
    .filter((line, index) => index === 0 || (/(?:\/|\.\/)(?:lib|app)\//.test(line) && !line.includes("node_modules")))
    .join("\n");
}

export function formatLog(kind, entry) {
  const clean = redact(entry);
  if (kind === "progress") {
    return `${clean.at || new Date().toISOString()}  ${clean.detail || JSON.stringify(clean)}`;
  }
  return [
    "===== ERROR =====",
    line("time", clean.at),
    line("step", clean.step),
    line("user", clean.user),
    line("side", clean.side),
    line("file", clean.file),
    line("folder", clean.folder),
    line("itemId", clean.itemId),
    line("itemIds", clean.itemIds),
    line("status", clean.status),
    line("method", clean.method),
    line("path", clean.path),
    line("message", clean.message),
    line("fix", clean.fix),
    line("body", clean.body),
    line("stack", shortenStack(clean.stack)),
    "===== END ERROR =====",
  ].filter(Boolean).join("\n");
}

export async function writeLog(projectId, jobId, kind, entry) {
  try {
    const payload = { at: new Date().toISOString(), kind, ...entry };
    await sql(
      "insert into run_logs (id, project_id, job_id, kind, body) values ($1, $2, $3, $4, $5)",
      [randomUUID(), projectId, jobId || "", kind, formatLog(kind, payload)],
    );
  } catch (error) {
    console.error("Could not write the run log.", error);
  }
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function percentDone(done, total) {
  if (!total) return "";
  return `${Math.min(100, (Number(done) / Number(total)) * 100).toFixed(1)}%`;
}
