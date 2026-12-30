import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { id as newId } from "../../../../../lib/store.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const sourceEmail = String(body.sourceEmail || "").trim().toLowerCase();
  const destEmail = String(body.destEmail || "").trim().toLowerCase();
  if (!sourceEmail || !destEmail) return json({ error: "Choose both email addresses.", fix: "Map the source email to the destination email." }, 400);
  await sql(
    `insert into mailbox_users (id, project_id, side, email)
     values ($1, $2, 'destination', $3)
     on conflict (project_id, side, email) do nothing`,
    [newId(), id, destEmail],
  );
  await sql(
    `insert into user_maps (project_id, source_email, dest_email) values ($1, $2, $3)
     on conflict (project_id, source_email) do update set dest_email = excluded.dest_email`,
    [id, sourceEmail, destEmail],
  );
  return json({ ok: true });
}
