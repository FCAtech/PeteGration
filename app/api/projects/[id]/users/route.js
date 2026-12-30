import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { id } from "../../../../../lib/store.js";

function cleanEmail(value) {
  return String(value || "").trim().toLowerCase();
}

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id: projectId } = await params;
  const body = await request.json().catch(() => ({}));
  const side = body.side === "destination" ? "destination" : "source";
  const emails = String(body.emails || "")
    .split(/[\s,;]+/)
    .map(cleanEmail)
    .filter((email) => email.includes("@"));
  if (emails.length === 0) return json({ error: "Add at least one email address.", fix: "Paste one email address per line." }, 400);
  for (const email of emails) {
    await sql(
      `insert into mailbox_users (id, project_id, side, email)
       values ($1, $2, $3, $4)
       on conflict (project_id, side, email) do nothing`,
      [id(), projectId, side, email],
    );
  }
  return json({ ok: true, added: emails.length });
}

export async function PATCH(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id: projectId } = await params;
  const body = await request.json().catch(() => ({}));
  const side = body.side === "destination" ? "destination" : "source";
  const current = cleanEmail(body.email);
  const next = cleanEmail(body.nextEmail);
  if (!current.includes("@") || !next.includes("@")) {
    return json({ error: "Enter a valid email address.", fix: "Type the address that should be used for this mailbox." }, 400);
  }
  const row = (await sql("select id from mailbox_users where project_id = $1 and side = $2 and email = $3", [projectId, side, current]))[0];
  if (!row) return json({ error: "That address is not on this list.", fix: "Reload the project and edit the address again." }, 404);
  const clash = (await sql("select id from mailbox_users where project_id = $1 and side = $2 and email = $3", [projectId, side, next]))[0];
  if (clash && next !== current) {
    return json({ error: "That address is already on this list.", fix: "Use the existing row, or enter a different address." }, 400);
  }
  await sql(
    "update mailbox_users set email = $4, status = 'unchecked', error_what = '', error_fix = '' where project_id = $1 and side = $2 and email = $3",
    [projectId, side, current, next],
  );
  if (side === "source") {
    await sql("update user_maps set source_email = $3 where project_id = $1 and source_email = $2", [projectId, current, next]);
    await sql("update watermarks set source_email = $3 where project_id = $1 and source_email = $2", [projectId, current, next]);
  } else {
    await sql("update user_maps set dest_email = $3 where project_id = $1 and dest_email = $2", [projectId, current, next]);
  }
  return json({ ok: true, email: next });
}

export async function PUT(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id: projectId } = await params;
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  const row = (await sql(
    "select source_password_enc from mailbox_users where project_id = $1 and side = 'source' and email = $2",
    [projectId, email],
  ))[0];
  if (!row) return json({ error: "That address is not on this list.", fix: "Add the IMAP address, then save its username and password." }, 404);
  if (!username) {
    return json({ error: "The IMAP username is required.", fix: "Enter that mailbox username. Confirm signs in with this username and password." }, 400);
  }
  if (!password && !row.source_password_enc) {
    return json({ error: "The IMAP password is required.", fix: "Enter that mailbox password. It is stored only for this customer and is not shown again." }, 400);
  }
  const { encryptSecret } = await import("../../../../../lib/crypto.js");
  const secret = password ? await encryptSecret(password) : row.source_password_enc;
  await sql(
    "update mailbox_users set source_username = $3, source_password_enc = $4, status = 'unchecked', error_what = '', error_fix = '' where project_id = $1 and side = 'source' and email = $2",
    [projectId, email, username, secret],
  );
  return json({ ok: true });
}
