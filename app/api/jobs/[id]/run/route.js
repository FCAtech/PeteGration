import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { runUser } from "../../../../../lib/jobs.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const next = (await sql(
    "select source_email from job_users where job_id = $1 and status = 'waiting' order by source_email limit 1",
    [id],
  ))[0];
  if (!next) {
    const job = (await sql("select status from jobs where id = $1", [id]))[0];
    return json({ done: true, status: job?.status || "done" });
  }
  await runUser(id, next.source_email);
  const left = (await sql("select count(*)::int as n from job_users where job_id = $1 and status = 'waiting'", [id]))[0];
  return json({ done: (left?.n || 0) === 0, email: next.source_email });
}
