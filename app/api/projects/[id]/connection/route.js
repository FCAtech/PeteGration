import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { encryptSecret } from "../../../../../lib/crypto.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const side = body.side === "destination" ? "destination" : "source";
  const tenantId = String(body.tenantId || "").trim();
  const clientId = String(body.clientId || "").trim();
  const clientSecret = String(body.clientSecret || "");
  if (!tenantId || !clientId) {
    return json({ error: "Tenant ID and client ID are required.", fix: "Copy both values from the app registration, then save again." }, 400);
  }
  const existing = (await sql("select client_secret_enc from connections where project_id = $1 and side = $2", [id, side]))[0];
  if (!clientSecret && !existing?.client_secret_enc) {
    return json({ error: "Client secret is required.", fix: "Paste the client secret from the app registration. It is stored only for this customer." }, 400);
  }
  const secret = clientSecret ? await encryptSecret(clientSecret) : existing.client_secret_enc;
  await sql(
    `insert into connections (project_id, side, tenant_id, client_id, client_secret_enc)
     values ($1, $2, $3, $4, $5)
     on conflict (project_id, side)
     do update set tenant_id = excluded.tenant_id, client_id = excluded.client_id, client_secret_enc = excluded.client_secret_enc`,
    [id, side, tenantId, clientId, secret],
  );
  return json({ ok: true });
}
