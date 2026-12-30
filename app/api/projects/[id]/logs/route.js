import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const jobId = new URL(request.url).searchParams.get("job") || "";
  const progress = jobId
    ? await sql(
      "select body from run_logs where project_id = $1 and kind = 'progress' and job_id = $2 order by created_at",
      [id, jobId],
    )
    : await sql(
      "select body from run_logs where project_id = $1 and kind = 'progress' order by created_at",
      [id],
    );
  const errors = await sql(
    "select body from run_logs where project_id = $1 and kind = 'error' order by created_at",
    [id],
  );
  const job = jobId
    ? (await sql("select id, mode, status, bytes_done, bytes_total, size_note from jobs where id = $1 and project_id = $2", [jobId, id]))[0]
    : (await sql("select id, mode, status, bytes_done, bytes_total, size_note from jobs where project_id = $1 order by created_at desc limit 1", [id]))[0];
  return json({
    progressLog: progress.map((row) => row.body).join("\n"),
    errorLog: errors.map((row) => row.body).join("\n\n"),
    job: job || null,
  });
}
