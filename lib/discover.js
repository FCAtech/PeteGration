import { sql } from "./db.js";
import { id, connectionFor } from "./store.js";
import { getToken, graph, graphPages } from "./graph.js";

const KEEP = new Set(["user", "shared"]);

async function mapPool(items, limit, worker) {
  const results = [];
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await worker(items[current]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export async function discoverSourceMailboxes(projectId) {
  const project = (await sql("select source_type from projects where id = $1", [projectId]))[0];
  if (!project) {
    const error = new Error("That project was not found.");
    error.fix = "Open the project again.";
    throw error;
  }
  if (project.source_type !== "microsoft365") {
    const error = new Error("This source cannot list mailboxes automatically.");
    error.fix = project.source_type === "imap"
      ? "IMAP cannot list mailboxes. Add each source address, and add the destination address separately if it is different."
      : "Automatic mailbox discovery is available for a Microsoft 365 source. Add the source addresses, and add the destination addresses separately if they are different.";
    throw error;
  }

  const token = await getToken(await connectionFor(projectId, "source"));
  const users = await graphPages(token, "/users?$select=id,displayName,mail,userPrincipalName&$top=999");
  const found = [];
  await mapPool(users, 4, async (user) => {
    const email = String(user.mail || user.userPrincipalName || "").trim().toLowerCase();
    if (!email.includes("@")) return;
    try {
      const purpose = await graph(token, `/users/${encodeURIComponent(user.id)}/mailboxSettings/userPurpose`);
      const kind = String(purpose.value || "").toLowerCase();
      if (!KEEP.has(kind)) return;
      found.push({ email, displayName: user.displayName || "", kind });
    } catch (error) {
      if (error.status === 404) return;
      throw error;
    }
  });

  found.sort((a, b) => a.email.localeCompare(b.email));
  for (const mailbox of found) {
    await sql(
      `insert into mailbox_users (id, project_id, side, email, display_name, mailbox_kind)
       values ($1, $2, 'source', $3, $4, $5)
       on conflict (project_id, side, email)
       do update set display_name = excluded.display_name, mailbox_kind = excluded.mailbox_kind`,
      [id(), projectId, mailbox.email, mailbox.displayName, mailbox.kind],
    );
  }
  return { found: found.length, shared: found.filter((item) => item.kind === "shared").length };
}
