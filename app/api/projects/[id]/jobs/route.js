import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { id } from "../../../../../lib/store.js";
import { writeLog } from "../../../../../lib/log.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id: projectId } = await params;
  const body = await request.json().catch(() => ({}));
  const mode = body.mode === "full" ? "full" : "prestage";
  const project = (await sql("select * from projects where id = $1", [projectId]))[0];
  if (!project) return json({ error: "That project was not found.", fix: "Open the project again." }, 404);
  if (!["microsoft365", "exchange", "imap"].includes(project.source_type)) {
    return json({ error: "This source cannot be copied.", fix: "Choose Microsoft 365, on-premises Exchange, or IMAP as the source." }, 400);
  }
  const maps = await sql("select source_email, dest_email from user_maps where project_id = $1", [projectId]);
  if (maps.length === 0) return json({ error: "No users are mapped.", fix: "Map each source email to a destination email, then start the run." }, 400);
  const jobId = id();
  await sql("insert into jobs (id, project_id, mode, status) values ($1, $2, $3, 'running')", [jobId, projectId, mode]);
  await writeLog(projectId, jobId, "progress", {
    detail: `Started ${mode} for ${maps.length} user${maps.length === 1 ? "" : "s"}.`,
  });
  for (const map of maps) {
    await sql(
      "insert into job_users (job_id, source_email, dest_email, status) values ($1, $2, $3, 'waiting')",
      [jobId, map.source_email, map.dest_email],
    );
  }
  return json({ id: jobId });
}
