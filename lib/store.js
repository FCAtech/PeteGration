import { randomUUID } from "node:crypto";
import { sql } from "./db.js";
import { decryptSecret } from "./crypto.js";

export function id() {
  return randomUUID();
}

function missing(side, message, fix) {
  const error = new Error(message);
  error.fix = fix;
  error.side = side;
  throw error;
}

export async function connectionFor(projectId, side) {
  const project = (await sql("select source_type from projects where id = $1", [projectId]))[0];
  if (side === "destination" || project?.source_type === "microsoft365") {
    return microsoftConnectionFor(projectId, side);
  }
  if (project?.source_type === "exchange") return exchangeConnectionFor(projectId);
  if (project?.source_type === "imap") return imapConnectionFor(projectId);
  missing(side, "The source connection is not saved.", "Save the source connection, then try again.");
}

export async function microsoftConnectionFor(projectId, side) {
  const rows = await sql("select * from connections where project_id = $1 and side = $2", [projectId, side]);
  const row = rows[0];
  if (!row || !row.tenant_id || !row.client_id || !row.client_secret_enc) {
    missing(
      side,
      `${side === "source" ? "Source" : "Destination"} connection is not saved.`,
      "Enter the tenant ID, client ID, and client secret, then save the connection.",
    );
  }
  return {
    kind: "microsoft365",
    tenantId: row.tenant_id,
    clientId: row.client_id,
    clientSecret: await decryptSecret(row.client_secret_enc),
  };
}

export async function exchangeConnectionFor(projectId) {
  const rows = await sql("select * from connections where project_id = $1 and side = 'source'", [projectId]);
  const row = rows[0];
  if (!row || !row.host || !row.username || !row.client_secret_enc) {
    missing(
      "source",
      "Exchange connection is not saved.",
      "Enter the EWS URL, the account that can read the mailboxes, and that account's password, then save the connection.",
    );
  }
  return {
    kind: "exchange",
    ewsUrl: row.host,
    username: row.username,
    password: await decryptSecret(row.client_secret_enc),
  };
}

export async function imapConnectionFor(projectId) {
  const rows = await sql("select * from connections where project_id = $1 and side = 'source'", [projectId]);
  const row = rows[0];
  if (!row || !row.host || !row.port) {
    missing(
      "source",
      "IMAP connection is not saved.",
      "Enter the IMAP server name and port, then save the connection.",
    );
  }
  return {
    kind: "imap",
    host: row.host,
    port: Number(row.port) || 993,
    useSsl: row.use_ssl !== false,
  };
}

export async function imapUserSecret(projectId, email) {
  const row = (await sql(
    "select source_username, source_password_enc from mailbox_users where project_id = $1 and side = 'source' and email = $2",
    [projectId, email],
  ))[0];
  if (!row?.source_password_enc) {
    missing(
      "source",
      `IMAP password is not saved for ${email}.`,
      "Enter that mailbox username and password on the Source tab, save them, and confirm again.",
    );
  }
  return {
    username: row.source_username || email,
    password: await decryptSecret(row.source_password_enc),
  };
}

export function publicConnection(row) {
  if (!row) return null;
  return {
    side: row.side,
    tenant_id: row.tenant_id || "",
    client_id: row.client_id || "",
    host: row.host || "",
    port: row.port || 0,
    username: row.username || "",
    use_ssl: row.use_ssl !== false,
    discover_note: row.discover_note || "",
    has_secret: Boolean(row.client_secret_enc),
  };
}
