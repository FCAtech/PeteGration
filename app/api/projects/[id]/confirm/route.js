import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { confirmUser } from "../../../../../lib/jobs.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const side = body.side === "destination" ? "destination" : "source";
  const email = String(body.email || "").trim().toLowerCase();
  const project = (await sql("select source_type from projects where id = $1", [id]))[0];
  if (!project) return json({ error: "That project was not found.", fix: "Open the project again." }, 404);
  const result = await confirmUser(id, side, email);
  return json(result);
}
