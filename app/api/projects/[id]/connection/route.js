import { viewer, json } from "../../../../../lib/auth.js";
import { sql } from "../../../../../lib/db.js";
import { encryptSecret } from "../../../../../lib/crypto.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const side = body.side === "destination" ? "destination" : "source";
  const project = (await sql("select source_type from projects where id = $1", [id]))[0];
  if (!project) return json({ error: "That project was not found.", fix: "Open the project again." }, 404);
  const existing = (await sql("select * from connections where project_id = $1 and side = $2", [id, side]))[0];

  if (side === "destination" || project.source_type === "microsoft365") {
    const tenantId = String(body.tenantId || "").trim();
    const clientId = String(body.clientId || "").trim();
    const clientSecret = String(body.clientSecret || "");
    if (!tenantId || !clientId) {
      return json({ error: "Tenant ID and client ID are required.", fix: "Copy both values from the app registration, then save again." }, 400);
    }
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

  if (project.source_type === "exchange") {
    const host = String(body.ewsUrl || body.host || "").trim();
    const username = String(body.username || "").trim();
    const password = String(body.password || body.clientSecret || "");
    if (!host || !username) {
      return json({ error: "EWS URL and username are required.", fix: "Enter the Exchange EWS URL and the account that can read the mailboxes, then save again." }, 400);
    }
    if (!/^https?:\/\//i.test(host)) {
      return json({ error: "The EWS URL must start with https://.", fix: "Paste the full EWS URL, such as https://mail.example.com/EWS/Exchange.asmx." }, 400);
    }
    if (!password && !existing?.client_secret_enc) {
      return json({ error: "The Exchange password is required.", fix: "Enter the password for the Exchange account. It is stored only for this customer and is not shown again." }, 400);
    }
    const secret = password ? await encryptSecret(password) : existing.client_secret_enc;
    await sql(
      `insert into connections (project_id, side, host, username, client_secret_enc)
       values ($1, 'source', $2, $3, $4)
       on conflict (project_id, side)
       do update set host = excluded.host, username = excluded.username, client_secret_enc = excluded.client_secret_enc`,
      [id, host, username, secret],
    );
    return json({ ok: true });
  }

  const host = String(body.host || "").trim();
  const port = Number(body.port || 993);
  const useSsl = body.useSsl !== false && body.useSsl !== "false";
  if (!host || !port) {
    return json({ error: "IMAP server name and port are required.", fix: "Enter the IMAP server and port, usually 993 with TLS, then save again." }, 400);
  }
  await sql(
    `insert into connections (project_id, side, host, port, use_ssl)
     values ($1, 'source', $2, $3, $4)
     on conflict (project_id, side)
     do update set host = excluded.host, port = excluded.port, use_ssl = excluded.use_ssl`,
    [id, host, port, useSsl],
  );
  return json({ ok: true });
}
