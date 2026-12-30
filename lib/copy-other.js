import { sql } from "./db.js";
import { writeLog } from "./log.js";
import { exchangeConnectionFor, imapConnectionFor, imapUserSecret, microsoftConnectionFor } from "./store.js";
import { getToken } from "./graph.js";
import {
  confirmExchangeMailbox,
  exchangeMailboxSize,
  exportExchangeItem,
  getExchangeMime,
  listExchangeFolders,
  listExchangeItems,
} from "./ews.js";
import { confirmImapMailbox, fetchImapMessage, listImapFoldersOn, listImapMessageMeta, withImap } from "./imap.js";
import {
  destMailbox,
  ensureDestFolder,
  importContactFromMime,
  importMailMime,
  importOpaqueItem,
  listDestFolders,
  wellKnownDestFolder,
} from "./destwrite.js";

function cutoff() {
  return Date.now() - 30 * 24 * 60 * 60 * 1000;
}

function inMode(mode, modified) {
  const time = Date.parse(modified || "") || 0;
  if (mode === "prestage") return time > 0 && time < cutoff();
  return true;
}

function errorEntry(error, extra = {}) {
  return {
    message: error?.message || "The operation failed.",
    fix: error?.fix || "",
    status: error?.status || "",
    method: error?.method || "",
    path: error?.path || "",
    body: error?.body || "",
    stack: error?.stack || "",
    ...extra,
  };
}

export const IMAP_SCOPE_NOTE = "IMAP carries mail. Contacts and calendar are not on this IMAP source, so this user is not marked done.";

export async function confirmExchangeUser(projectId, email) {
  const connection = await exchangeConnectionFor(projectId);
  await confirmExchangeMailbox(connection, email);
}

export async function confirmImapUser(projectId, email) {
  const connection = await imapConnectionFor(projectId);
  const secret = await imapUserSecret(projectId, email);
  await confirmImapMailbox(connection, secret.username, secret.password);
}

async function alreadyCopied(projectId, sourceEmail, itemKey, changeKey, mode) {
  const marks = await sql(
    "select change_key from watermarks where project_id = $1 and source_email = $2 and item_key = $3",
    [projectId, sourceEmail, itemKey],
  );
  return mode === "full" && marks[0]?.change_key && marks[0].change_key === changeKey;
}

async function remember(projectId, sourceEmail, itemKey, changeKey, destId) {
  await sql(
    `insert into watermarks (project_id, source_email, item_key, change_key, dest_id)
     values ($1, $2, $3, $4, $5)
     on conflict (project_id, source_email, item_key)
     do update set change_key = excluded.change_key, dest_id = excluded.dest_id`,
    [projectId, sourceEmail, itemKey, changeKey || "", destId || ""],
  );
}

export async function measureExchangeMailbox(projectId, email) {
  const connection = await exchangeConnectionFor(projectId);
  return exchangeMailboxSize(connection, email);
}

export async function copyExchangeUser(project, job, mapRow, progress) {
  const source = await exchangeConnectionFor(project.id);
  await confirmExchangeMailbox(source, mapRow.source_email);
  const dest = await microsoftConnectionFor(project.id, "destination");
  const destToken = await getToken(dest);
  const destId = await destMailbox(destToken, mapRow.dest_email);
  const destFolders = await listDestFolders(destToken, destId);
  const destByPath = new Map(destFolders.map((folder) => [folder.path.toLowerCase(), folder]));
  const folders = await listExchangeFolders(source, mapRow.source_email);
  let copied = 0;
  let failed = 0;
  let lastError = null;

  for (const folder of folders) {
    const items = await listExchangeItems(source, mapRow.source_email, folder.id);
    const destFolder = await ensureDestFolder(destToken, destId, wellKnownDestFolder(folder), destByPath);
    for (const item of items) {
      if (!inMode(job.mode, item.lastModified)) continue;
      const itemKey = `ews:${item.id}`;
      if (await alreadyCopied(project.id, mapRow.source_email, itemKey, item.changeKey, job.mode)) continue;
      try {
        let destItem = "";
        const kind = String(folder.type || item.itemClass || "").toUpperCase();
        if (kind.includes("APPOINTMENT") || kind.includes("CONTACT") || kind.includes("IPF.NOTE") || kind.includes("IPM.NOTE") || !kind) {
          const exported = await exportExchangeItem(source, mapRow.source_email, item.id, item.changeKey);
          if (!exported) {
            throw Object.assign(new Error("Exchange did not export that mailbox item."), {
              fix: "Confirm the Exchange service account can export mailbox items with ApplicationImpersonation, then retry this user.",
            });
          }
          const imported = await importOpaqueItem(destToken, destId, destFolder.id, exported);
          destItem = imported.itemId || "";
        } else {
          const full = await getExchangeMime(source, mapRow.source_email, item.id);
          if (!full.mime.length) {
            throw Object.assign(new Error("Exchange did not return the message content."), {
              fix: "Confirm the Exchange account can read that mailbox, then retry this user.",
            });
          }
          const imported = await importMailMime(destToken, mapRow.dest_email, destFolder.wellKnownName || destFolder.displayName, full.mime);
          destItem = imported.id || "";
        }
        await remember(project.id, mapRow.source_email, itemKey, item.changeKey, destItem);
        copied += 1;
        progress.bytesDone += Number(item.size) || 0;
        await progress.maybeWrite(`Copied Exchange item in ${folder.path}`);
      } catch (error) {
        failed += 1;
        lastError = { what: error.message, fix: error.fix || "Confirm the Exchange and Microsoft 365 connections, then retry this user." };
        await writeLog(project.id, job.id, "error", errorEntry(error, {
          step: "copy Exchange item",
          user: mapRow.source_email,
          folder: folder.path,
          itemId: item.id,
        }));
      }
    }
  }
  return { copied, failed, lastError };
}

export async function copyImapUser(project, job, mapRow, progress) {
  const source = await imapConnectionFor(project.id);
  const secret = await imapUserSecret(project.id, mapRow.source_email);
  const dest = await microsoftConnectionFor(project.id, "destination");
  const destToken = await getToken(dest);
  const destId = await destMailbox(destToken, mapRow.dest_email);
  const destFolders = await listDestFolders(destToken, destId);
  const destByPath = new Map(destFolders.map((folder) => [folder.path.toLowerCase(), folder]));
  let copied = 0;
  let failed = 0;
  let lastError = null;

  await withImap(source, secret.username, secret.password, async (session) => {
    await session.command("SELECT INBOX");
    const folders = await listImapFoldersOn(session);
    for (const folder of folders) {
      const destFolder = await ensureDestFolder(
        destToken,
        destId,
        wellKnownDestFolder({ displayName: folder.name, path: folder.name, type: "IPF.Note" }),
        destByPath,
      );
      const messages = await listImapMessageMeta(session, folder.name);
      for (const message of messages) {
        const modified = message.internalDate ? new Date(message.internalDate).toISOString() : "";
        if (!inMode(job.mode, modified)) continue;
        const itemKey = `imap:${folder.name}:${message.uid}`;
        const changeKey = `${message.size}:${message.internalDate}`;
        if (await alreadyCopied(project.id, mapRow.source_email, itemKey, changeKey, job.mode)) continue;
        try {
          const full = await fetchImapMessage(session, message.uid);
          const imported = await importMailMime(destToken, mapRow.dest_email, destFolder.wellKnownName || destFolder.displayName, full.mime);
          await remember(project.id, mapRow.source_email, itemKey, changeKey, imported.id || "");
          copied += 1;
          progress.bytesDone += Number(full.size) || full.mime.length || 0;
          await progress.maybeWrite(`Copied IMAP message in ${folder.name}`);
        } catch (error) {
          failed += 1;
          lastError = { what: error.message, fix: error.fix || "Confirm the IMAP mailbox and the destination, then retry this user." };
          await writeLog(project.id, job.id, "error", errorEntry(error, {
            step: "copy IMAP message",
            user: mapRow.source_email,
            folder: folder.name,
            itemId: message.uid,
          }));
        }
      }
    }
  });

  await writeLog(project.id, job.id, "progress", {
    detail: `${mapRow.source_email}: ${IMAP_SCOPE_NOTE}`,
    user: mapRow.source_email,
  });
  return {
    copied,
    failed,
    lastError: lastError || { what: IMAP_SCOPE_NOTE, fix: "Copy contacts and calendar from a source that holds them. IMAP itself cannot supply those items." },
    incomplete: true,
  };
}

export { importContactFromMime };
