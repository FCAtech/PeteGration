import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { confirmUser } from "../../../../../lib/jobs.js";
import { writeLog } from "../../../../../lib/log.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const side = body.side === "destination" ? "destination" : "source";
  const email = String(body.email || "").trim().toLowerCase();
  const project = (await sql("select source_type from projects where id = $1", [id]))[0];
  if (!project) return json({ error: "That project was not found.", fix: "Open the project again." }, 404);
  if (project.source_type !== "microsoft365" && side === "source") {
    const what = "This source type is not connected yet.";
    const fix = "Microsoft 365 source connections are available in this version. On-premises Exchange and IMAP come next.";
    await sql(
      "update mailbox_users set status = 'bad', error_what = $4, error_fix = $5 where project_id = $1 and side = $2 and email = $3",
      [id, side, email, what, fix],
    );
    await writeLog(id, "", "error", {
      step: "confirm connection",
      side,
      user: email,
      message: what,
      fix,
      path: project.source_type,
    });
    return json({ status: "bad", what, fix });
  }
  const result = await confirmUser(id, side, email);
  return json(result);
}
