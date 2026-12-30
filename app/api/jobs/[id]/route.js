import { viewer, json } from "../../../../lib/auth.js";
import { sql } from "../../../../lib/db.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const job = (await sql("select * from jobs where id = $1", [id]))[0];
  if (!job) return json({ error: "That run was not found.", fix: "Start the run again from the project." }, 404);
  const users = await sql("select * from job_users where job_id = $1 order by source_email", [id]);
  return json({ job, users });
}
