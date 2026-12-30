import { randomUUID } from "node:crypto";
import { sql } from "./db.js";
import { toCsv } from "./csv.js";

const SECRET_KEYS = /^(authorization|client_secret|clientSecret|access_token|refresh_token|password|secret|importUrl|uploadUrl|imapPassword|sourcePassword|ewsPassword)$/i;

export function redact(value) {
  if (value == null) return value;
  if (typeof value === "string") {
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
      .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, "Basic [redacted]")
      .replace(/(client_secret|access_token|refresh_token|password|passwd)=([^&\s]+)/gi, "$1=[redacted]")
      .replace(/\bLOGIN\s+"?(?:\\.|[^"\s])+"?\s+"?(?:\\.|[^"\s])+"?/gi, "LOGIN [redacted]")
      .replace(/https:\/\/[^\s"]*(?:upload|import)[^\s"]*/gi, "[redacted-upload-url]");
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
    .filter((entry, index) => index === 0 || (/(?:\/|\.\/)(?:lib|app)\//.test(entry) && !entry.includes("node_modules")))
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

function responseText(value) {
  if (value == null || value === "") return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function payloadFromEntry(kind, entry) {
  const clean = redact(entry);
  return {
    time: clean.at || new Date().toISOString(),
    kind,
    step_or_detail: kind === "progress" ? (clean.detail || "") : (clean.step || clean.detail || ""),
    user: clean.user || "",
    side: clean.side || "",
    status: clean.status == null ? "" : String(clean.status),
    method: clean.method || "",
    path: clean.path || "",
    message: clean.message || (kind === "progress" ? (clean.detail || "") : ""),
    fix: clean.fix || "",
    response: responseText(clean.body || clean.response || ""),
  };
}

function parseStoredBody(kind, body, createdAt) {
  if (kind === "progress") {
    const match = String(body || "").match(/^(\S+)\s{2}([\s\S]*)$/);
    return {
      time: match?.[1] || createdAt || "",
      kind: "progress",
      step_or_detail: match?.[2] || body || "",
      user: "",
      side: "",
      status: "",
      method: "",
      path: "",
      message: match?.[2] || body || "",
      fix: "",
      response: "",
    };
  }
  const fields = {};
  for (const raw of String(body || "").split("\n")) {
    const split = raw.indexOf(": ");
    if (split === -1) continue;
    fields[raw.slice(0, split)] = raw.slice(split + 2);
  }
  return {
    time: fields.time || createdAt || "",
    kind: "error",
    step_or_detail: fields.step || "",
    user: fields.user || "",
    side: fields.side || "",
    status: fields.status || "",
    method: fields.method || "",
    path: fields.path || "",
    message: fields.message || "",
    fix: fields.fix || "",
    response: fields.body || "",
  };
}

export function rowsFromLogs(kind, logs) {
  return logs.map((row) => {
    if (row.payload) {
      try {
        const parsed = JSON.parse(row.payload);
        return redact({ ...payloadFromEntry(kind, {}), ...parsed, kind });
      } catch {
        // Fall through to the formatted body when an older payload cannot be read.
      }
    }
    return redact(parseStoredBody(kind, row.body, row.created_at));
  });
}

export function logsAsCsv(kind, logs) {
  return redact(toCsv(rowsFromLogs(kind, logs)));
}

export function logsAsText(logs) {
  return redact(logs.map((row) => row.body).join(logs[0] && String(logs[0].body || "").includes("===== ERROR =====") ? "\n\n" : "\n"));
}

export async function writeLog(projectId, jobId, kind, entry) {
  try {
    const payload = { at: new Date().toISOString(), kind, ...entry };
    const clean = redact(payload);
    await sql(
      "insert into run_logs (id, project_id, job_id, kind, body, payload) values ($1, $2, $3, $4, $5, $6)",
      [randomUUID(), projectId, jobId || "", kind, formatLog(kind, clean), JSON.stringify(payloadFromEntry(kind, clean))],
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
