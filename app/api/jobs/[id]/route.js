import { viewer, json } from "../../../../lib/auth.js";
import { sql } from "../../../../lib/db.js";
import { redact } from "../../../../lib/log.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const job = (await sql("select * from jobs where id = $1", [id]))[0];
  if (!job) return json({ error: "That run was not found.", fix: "Start the run again from the project." }, 404);
  const users = await sql("select * from job_users where job_id = $1 order by source_email", [id]);
  const progress = await sql(
    "select body from run_logs where job_id = $1 and kind = 'progress' order by created_at",
    [id],
  );
  const errors = await sql(
    "select body from run_logs where job_id = $1 and kind = 'error' order by created_at",
    [id],
  );
  return json({
    job,
    users,
    progressLog: redact(progress.map((row) => row.body).join("\n")),
    errorLog: redact(errors.map((row) => row.body).join("\n")),
  });
}
