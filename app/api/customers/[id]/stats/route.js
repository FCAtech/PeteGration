import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { customerStats } from "../../../../../lib/stats.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const customer = (await sql("select id from customers where id = $1", [id]))[0];
  if (!customer) return json({ error: "That customer was not found.", fix: "Open the customer from the customer list." }, 404);
  return json(await customerStats(id));
}
