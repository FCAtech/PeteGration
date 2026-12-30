import { viewer, json } from "../../../lib/auth.js";
import { sql } from "../../../lib/db.js";
import { id } from "../../../lib/store.js";

export async function GET(request) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const q = new URL(request.url).searchParams.get("q")?.trim() || "";
  const rows = q
    ? await sql("select id, name, created_at from customers where name ilike $1 order by name", [`%${q}%`])
    : await sql("select id, name, created_at from customers order by name");
  return json({ customers: rows, viewer: identity.name || identity.email || "Signed in" });
}

export async function POST(request) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (!name) return json({ error: "Enter a customer name.", fix: "Type the customer name and create it again." }, 400);
  const customerId = id();
  await sql("insert into customers (id, name) values ($1, $2)", [customerId, name]);
  return json({ id: customerId, name });
}
