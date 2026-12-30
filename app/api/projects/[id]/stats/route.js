import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { projectStats } from "../../../../../lib/stats.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const project = (await sql("select id from projects where id = $1", [id]))[0];
  if (!project) return json({ error: "That project was not found.", fix: "Open the project again." }, 404);
  return json(await projectStats(id));
}
