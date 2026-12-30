import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { logsAsCsv, logsAsText, redact } from "../../../../../lib/log.js";

async function loadLogs(projectId, jobId) {
  const progress = jobId
    ? await sql(
      "select body, payload, created_at from run_logs where project_id = $1 and kind = 'progress' and job_id = $2 order by created_at",
      [projectId, jobId],
    )
    : await sql(
      "select body, payload, created_at from run_logs where project_id = $1 and kind = 'progress' order by created_at",
      [projectId],
    );
  const errors = await sql(
    "select body, payload, created_at from run_logs where project_id = $1 and kind = 'error' order by created_at",
    [projectId],
  );
  return { progress, errors };
}

function downloadName(kind, format) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `${kind === "error" ? "error-log" : "transfer-log"}-${stamp}.${format === "txt" ? "txt" : "csv"}`;
}

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const url = new URL(request.url);
  const jobId = url.searchParams.get("job") || "";
  const download = url.searchParams.get("download") || "";
  const format = url.searchParams.get("format") === "txt" ? "txt" : "csv";
  const { progress, errors } = await loadLogs(id, jobId);

  if (download === "error" || download === "progress") {
    const rows = download === "error" ? errors : progress;
    const body = format === "txt" ? logsAsText(rows) : logsAsCsv(download, rows);
    return new Response(redact(body), {
      status: 200,
      headers: {
        "content-type": format === "txt" ? "text/plain; charset=utf-8" : "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${downloadName(download, format)}"`,
        "cache-control": "private, no-store",
      },
    });
  }

  const job = jobId
    ? (await sql("select id, mode, status, bytes_done, bytes_total, size_note from jobs where id = $1 and project_id = $2", [jobId, id]))[0]
    : (await sql("select id, mode, status, bytes_done, bytes_total, size_note from jobs where project_id = $1 order by created_at desc limit 1", [id]))[0];
  return json({
    progressLog: redact(progress.map((row) => row.body).join("\n")),
    errorLog: redact(errors.map((row) => row.body).join("\n\n")),
    job: job || null,
  });
}
