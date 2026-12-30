import { randomUUID } from "node:crypto";
import { sql } from "./db.js";
import { decryptSecret } from "./crypto.js";

export function id() {
  return randomUUID();
}

export async function connectionFor(projectId, side) {
  const rows = await sql("select * from connections where project_id = $1 and side = $2", [projectId, side]);
  const row = rows[0];
  if (!row || !row.tenant_id || !row.client_id || !row.client_secret_enc) {
    const error = new Error(`${side === "source" ? "Source" : "Destination"} connection is not saved.`);
    error.fix = "Enter the tenant ID, client ID, and client secret, then save the connection.";
    throw error;
  }
  return {
    tenantId: row.tenant_id,
    clientId: row.client_id,
    clientSecret: await decryptSecret(row.client_secret_enc),
  };
}
