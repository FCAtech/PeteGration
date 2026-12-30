import { graph, mailboxIdFor } from "./graph.js";

export async function destMailbox(token, email) {
  return mailboxIdFor(token, email);
}

export async function listDestFolders(token, mailboxId) {
  const roots = [];
  let next = `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders`;
  while (next) {
    const page = await graph(token, next);
    roots.push(...(page.value || []));
    next = page["@odata.nextLink"] || "";
  }
  const found = [];
  async function walk(folder, path) {
    const name = folder.wellKnownName || folder.displayName || "Folder";
    const nextPath = path ? `${path}/${name}` : name;
    found.push({ ...folder, path: nextPath });
    if ((folder.childFolderCount || 0) > 0) {
      let childNext = `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders/${encodeURIComponent(folder.id)}/childFolders`;
      while (childNext) {
        const page = await graph(token, childNext);
        for (const child of page.value || []) await walk(child, nextPath);
        childNext = page["@odata.nextLink"] || "";
      }
    }
  }
  for (const folder of roots) await walk(folder, "");
  return found;
}

export async function ensureDestFolder(token, mailboxId, folder, destByPath) {
  if (folder.wellKnownName) {
    const match = [...destByPath.values()].find((item) => item.wellKnownName === folder.wellKnownName);
    if (match) return match;
  }
  const existing = destByPath.get(String(folder.path || folder.displayName).toLowerCase());
  if (existing) return existing;
  const path = folder.path || folder.displayName;
  const parentPath = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  const parent = parentPath ? destByPath.get(parentPath.toLowerCase()) : null;
  const body = { displayName: folder.displayName, type: folder.type || "IPF.Note" };
  const created = parent
    ? await graph(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders/${encodeURIComponent(parent.id)}/childFolders`, {
        method: "POST",
        body: JSON.stringify(body),
      })
    : await graph(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders`, {
        method: "POST",
        body: JSON.stringify(body),
      });
  const saved = { ...created, path };
  destByPath.set(path.toLowerCase(), saved);
  return saved;
}

export async function importOpaqueItem(token, mailboxId, folderId, data) {
  const session = await graph(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/createImportSession`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  const response = await fetch(session.importUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ FolderId: folderId, Mode: "create", Data: data }),
  });
  const body = await response.text().catch(() => "");
  if (!response.ok) {
    const error = new Error("The destination mailbox import did not accept that item.");
    error.fix = "Confirm the destination can create an import session, check quota, and retry this user.";
    error.status = response.status;
    error.method = "POST";
    error.path = "mailbox import session";
    error.body = body;
    throw error;
  }
  try {
    return JSON.parse(body);
  } catch {
    return {};
  }
}

export async function importMailMime(token, email, folderName, mime) {
  const encoded = Buffer.from(mime).toString("base64");
  const folder = folderName && folderName.toLowerCase() !== "inbox" ? folderName : "inbox";
  try {
    return await graph(token, `/users/${encodeURIComponent(email)}/mailFolders/${encodeURIComponent(folder)}/messages`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: encoded,
    });
  } catch (first) {
    const created = await graph(token, `/users/${encodeURIComponent(email)}/messages`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: encoded,
    });
    if (created?.id && folder !== "inbox" && folder !== "drafts") {
      try {
        const destFolder = await graph(token, `/users/${encodeURIComponent(email)}/mailFolders/${encodeURIComponent(folder)}`);
        await graph(token, `/users/${encodeURIComponent(email)}/messages/${encodeURIComponent(created.id)}/move`, {
          method: "POST",
          body: JSON.stringify({ destinationId: destFolder.id }),
        });
      } catch {
        return created;
      }
    }
    if (!created?.id) throw first;
    return created;
  }
}

function headerValue(mime, name) {
  const text = Buffer.from(mime).toString("utf8");
  const match = text.match(new RegExp(`^${name}:\\s*([^\\r\\n]+)`, "im"));
  return match ? match[1].trim() : "";
}

export async function importContactFromMime(token, email, mime, subject) {
  const displayName = subject || headerValue(mime, "Subject") || headerValue(mime, "From") || "Imported contact";
  return graph(token, `/users/${encodeURIComponent(email)}/contacts`, {
    method: "POST",
    body: JSON.stringify({
      displayName,
      givenName: displayName,
    }),
  });
}

export function wellKnownDestFolder(folder) {
  const type = String(folder.type || folder.folderClass || "").toUpperCase();
  const name = String(folder.displayName || folder.path || "").toLowerCase();
  if (type === "IPF.CONTACT" || name === "contacts") return { displayName: "Contacts", type: "IPF.Contact", wellKnownName: "contacts", path: "Contacts" };
  if (type === "IPF.APPOINTMENT" || name === "calendar") return { displayName: "Calendar", type: "IPF.Appointment", wellKnownName: "calendar", path: "Calendar" };
  if (name === "inbox") return { displayName: "Inbox", type: "IPF.Note", wellKnownName: "inbox", path: "Inbox" };
  return { displayName: folder.displayName || folder.name || "Folder", type: folder.type || folder.folderClass || "IPF.Note", path: folder.path || folder.displayName || folder.name || "Folder" };
}
