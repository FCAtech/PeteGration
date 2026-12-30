import { viewer, json } from "../../../../lib/auth.js";
import { sql } from "../../../../lib/db.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const customer = (await sql("select id, name from customers where id = $1", [id]))[0];
  if (!customer) return json({ error: "That customer was not found.", fix: "Go back to the customer list and open the customer again." }, 404);
  const projects = await sql("select id, name, source_type, include_onedrive from projects where customer_id = $1 order by created_at", [id]);
  return json({ customer, projects });
}
