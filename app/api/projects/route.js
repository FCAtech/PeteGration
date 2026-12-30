import { viewer, json } from "../../../lib/auth.js";
import { sql } from "../../../lib/db.js";
import { id } from "../../../lib/store.js";

export async function POST(request) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const body = await request.json().catch(() => ({}));
  const customerId = String(body.customerId || "");
  const name = String(body.name || "").trim();
  const sourceType = String(body.sourceType || "microsoft365");
  if (!customerId || !name) return json({ error: "Enter a project name.", fix: "Name the project, then create it." }, 400);
  if (!["microsoft365", "exchange", "imap"].includes(sourceType)) {
    return json({ error: "Choose a source type.", fix: "Pick Microsoft 365, on-premises Exchange, or IMAP." }, 400);
  }
  const customer = (await sql("select id from customers where id = $1", [customerId]))[0];
  if (!customer) return json({ error: "That customer was not found.", fix: "Open the customer from the customer list." }, 404);
  const projectId = id();
  const includeOnedrive = sourceType === "microsoft365" && body.includeOnedrive !== false;
  await sql(
    "insert into projects (id, customer_id, name, source_type, include_onedrive) values ($1, $2, $3, $4, $5)",
    [projectId, customerId, name, sourceType, includeOnedrive],
  );
  return json({ id: projectId });
}
