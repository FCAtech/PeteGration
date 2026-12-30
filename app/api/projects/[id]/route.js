import { viewer, json } from "../../../../lib/auth.js";
import { sql } from "../../../../lib/db.js";
import { publicConnection } from "../../../../lib/store.js";

export async function GET(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const project = (await sql("select * from projects where id = $1", [id]))[0];
  if (!project) return json({ error: "That project was not found.", fix: "Open the customer and choose the project again." }, 404);
  const customer = (await sql("select id, name from customers where id = $1", [project.customer_id]))[0];
  const connections = (await sql("select side, tenant_id, client_id, host, port, username, use_ssl, discover_note, client_secret_enc from connections where project_id = $1", [id])).map(publicConnection);
  const users = await sql("select side, email, display_name, mailbox_kind, status, error_what, error_fix, note, source_username, source_password_enc <> '' as has_password from mailbox_users where project_id = $1 order by email", [id]);
  const maps = await sql("select source_email, dest_email from user_maps where project_id = $1 order by source_email", [id]);
  const jobs = await sql("select id, mode, status, created_at from jobs where project_id = $1 order by created_at desc", [id]);
  return json({ project, customer, connections, users, maps, jobs });
}

export async function PATCH(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  if (typeof body.includeOnedrive === "boolean") {
    await sql("update projects set include_onedrive = $2 where id = $1 and source_type = 'microsoft365'", [id, body.includeOnedrive]);
  }
  return json({ ok: true });
}
