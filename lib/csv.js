export const LOG_COLUMNS = [
  "time",
  "kind",
  "step_or_detail",
  "user",
  "side",
  "status",
  "method",
  "path",
  "message",
  "fix",
  "response",
];

export function csvEscape(value) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows) {
  const lines = [LOG_COLUMNS.join(",")];
  for (const row of rows) {
    lines.push(LOG_COLUMNS.map((column) => csvEscape(row[column])).join(","));
  }
  return `${lines.join("\n")}\n`;
}
