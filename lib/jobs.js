import { sql } from "./db.js";
import { connectionFor, microsoftConnectionFor } from "./store.js";
import { getToken, graph, graphPages, mailboxIdFor } from "./graph.js";
import { formatBytes, percentDone, writeLog } from "./log.js";
import {
  IMAP_SCOPE_NOTE,
  confirmExchangeUser,
  confirmImapUser,
  copyExchangeUser,
  copyImapUser,
  measureExchangeMailbox,
} from "./copy-other.js";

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

const SKIP_WELL_KNOWN = new Set(["recoverableitemsdeletions", "recoverableitemspurges", "recoverableitemsversions", "syncissues", "conflicts", "localfailures", "serverfailures"]);

function cutoff() {
  return Date.now() - 30 * 24 * 60 * 60 * 1000;
}

function inMode(mode, modified) {
  const time = Date.parse(modified || "") || 0;
  if (mode === "prestage") return time > 0 && time < cutoff();
  return true;
}

async function allFolders(token, mailboxId) {
  const roots = await graphPages(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders`);
  const found = [];
  async function walk(folder, path) {
    const name = folder.wellKnownName || folder.displayName || "Folder";
    if (SKIP_WELL_KNOWN.has(String(folder.wellKnownName || "").toLowerCase())) return;
    const nextPath = path ? `${path}/${name}` : name;
    found.push({ ...folder, path: nextPath });
    if ((folder.childFolderCount || 0) > 0) {
      const children = await graphPages(
        token,
        `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders/${encodeURIComponent(folder.id)}/childFolders`,
      );
      for (const child of children) await walk(child, nextPath);
    }
  }
  for (const folder of roots) await walk(folder, "");
  return found;
}

async function ensureDestFolder(token, mailboxId, folder, destByPath) {
  if (folder.wellKnownName) {
    const match = [...destByPath.values()].find((item) => item.wellKnownName === folder.wellKnownName);
    if (match) return match;
  }
  const existing = destByPath.get(folder.path.toLowerCase());
  if (existing) return existing;
  const parentPath = folder.path.includes("/") ? folder.path.slice(0, folder.path.lastIndexOf("/")) : "";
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
  const saved = { ...created, path: folder.path };
  destByPath.set(folder.path.toLowerCase(), saved);
  return saved;
}

async function measureMailbox(token, mailboxId, onFolder) {
  const folders = await allFolders(token, mailboxId);
  let bytes = 0;
  let items = 0;
  for (const folder of folders) {
    const rows = await graphPages(
      token,
      `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders/${encodeURIComponent(folder.id)}/items?$select=size`,
    );
    for (const row of rows) {
      bytes += Number(row.size) || 0;
      items += 1;
    }
    if (onFolder) await onFolder(folder.path, bytes, items);
  }
  return { bytes, items, folderCount: folders.length, folders };
}

async function copyMailbox(project, job, mapRow, progress, knownSourceFolders) {
  const source = await connectionFor(project.id, "source");
  const dest = await connectionFor(project.id, "destination");
  const sourceToken = await getToken(source);
  const destToken = await getToken(dest);
  const sourceMailbox = await mailboxIdFor(sourceToken, mapRow.source_email);
  const destMailbox = await mailboxIdFor(destToken, mapRow.dest_email);
  const sourceFolders = knownSourceFolders || await allFolders(sourceToken, sourceMailbox);
  const destFolders = await allFolders(destToken, destMailbox);
  const destByPath = new Map(destFolders.map((folder) => [folder.path.toLowerCase(), folder]));
  let copied = 0;
  let failed = 0;
  let lastError = null;

  for (const folder of sourceFolders) {
    const items = await graphPages(
      sourceToken,
      `/admin/exchange/mailboxes/${encodeURIComponent(sourceMailbox)}/folders/${encodeURIComponent(folder.id)}/items?$select=id,lastModifiedDateTime,changeKey,type,size`,
    );
    const selected = [];
    for (const item of items) {
      if (!inMode(job.mode, item.lastModifiedDateTime)) continue;
      const marks = await sql(
        "select change_key from watermarks where project_id = $1 and source_email = $2 and item_key = $3",
        [project.id, mapRow.source_email, `mail:${item.id}`],
      );
      if (job.mode === "full" && marks[0]?.change_key === item.changeKey) continue;
      selected.push(item);
    }
    if (selected.length === 0) continue;
    const destFolder = await ensureDestFolder(destToken, destMailbox, folder, destByPath);
    for (let i = 0; i < selected.length; i += 20) {
      const batch = selected.slice(i, i + 20);
      try {
        const exported = await graph(sourceToken, `/admin/exchange/mailboxes/${encodeURIComponent(sourceMailbox)}/exportItems`, {
          method: "POST",
          body: JSON.stringify({ itemIds: batch.map((item) => item.id) }),
        });
        const session = await graph(destToken, `/admin/exchange/mailboxes/${encodeURIComponent(destMailbox)}/createImportSession`, {
          method: "POST",
          body: JSON.stringify({}),
        });
        for (const item of exported.value || []) {
          const response = await fetch(session.importUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ FolderId: destFolder.id, Mode: "create", Data: item.data }),
          });
          if (!response.ok) {
            failed += 1;
            const body = await response.text().catch(() => "");
            lastError = {
              what: `A mailbox item in ${folder.displayName} could not be written.`,
              fix: "Open the destination mailbox, check quota and permissions, then retry this user.",
            };
            await writeLog(project.id, job.id, "error", {
              step: "import mailbox item",
              user: mapRow.source_email,
              folder: folder.path,
              itemId: item.itemId,
              status: response.status,
              body,
              fix: lastError.fix,
            });
            continue;
          }
          const created = await response.json().catch(() => ({}));
          const sourceItem = batch.find((row) => row.id === item.itemId);
          await sql(
            `insert into watermarks (project_id, source_email, item_key, change_key, dest_id)
             values ($1, $2, $3, $4, $5)
             on conflict (project_id, source_email, item_key)
             do update set change_key = excluded.change_key, dest_id = excluded.dest_id`,
            [project.id, mapRow.source_email, `mail:${item.itemId}`, sourceItem?.changeKey || item.changeKey || "", created.itemId || ""],
          );
          copied += 1;
          progress.bytesDone += Number(sourceItem?.size) || 0;
          await progress.maybeWrite(`Copied mailbox item in ${folder.path}`);
        }
      } catch (error) {
        failed += batch.length;
        lastError = { what: error.message, fix: error.fix || "Confirm both connections, then retry this user." };
        await writeLog(project.id, job.id, "error", errorEntry(error, {
          step: "export or import mailbox batch",
          user: mapRow.source_email,
          folder: folder.path,
          itemIds: batch.map((row) => row.id),
        }));
      }
    }
  }
  return { copied, failed, lastError };
}

async function listDrive(token, email, folderId = "root") {
  const path =
    folderId === "root"
      ? `/users/${encodeURIComponent(email)}/drive/root/children`
      : `/users/${encodeURIComponent(email)}/drive/items/${encodeURIComponent(folderId)}/children`;
  return graphPages(token, path);
}

async function ensureDriveFolder(token, email, parentId, name) {
  const children = await listDrive(token, email, parentId);
  const found = children.find((item) => item.folder && item.name === name);
  if (found) return found.id;
  const created = await graph(
    token,
    parentId === "root"
      ? `/users/${encodeURIComponent(email)}/drive/root/children`
      : `/users/${encodeURIComponent(email)}/drive/items/${encodeURIComponent(parentId)}/children`,
    {
      method: "POST",
      body: JSON.stringify({ name, folder: {}, "@microsoft.graph.conflictBehavior": "fail" }),
    },
  );
  return created.id;
}

async function copyDriveFolder(sourceToken, destToken, mapRow, sourceFolderId, destFolderId, job, project, counts) {
  const children = await listDrive(sourceToken, mapRow.source_email, sourceFolderId);
  for (const child of children) {
    if (child.folder) {
      const destId = await ensureDriveFolder(destToken, mapRow.dest_email, destFolderId, child.name);
      await copyDriveFolder(sourceToken, destToken, mapRow, child.id, destId, job, project, counts);
      continue;
    }
    if (!child.file) continue;
    if (!inMode(job.mode, child.lastModifiedDateTime)) continue;
    const marks = await sql(
      "select change_key from watermarks where project_id = $1 and source_email = $2 and item_key = $3",
      [project.id, mapRow.source_email, `drive:${child.id}`],
    );
    if (job.mode === "full" && marks[0]?.change_key === (child.eTag || child.cTag || "")) continue;
    try {
      const download = await graph(sourceToken, `/users/${encodeURIComponent(mapRow.source_email)}/drive/items/${encodeURIComponent(child.id)}/content`, {
        raw: true,
        redirect: "follow",
      });
      const bytes = Buffer.from(await download.arrayBuffer());
      const session = await graph(
        destToken,
        destFolderId === "root"
          ? `/users/${encodeURIComponent(mapRow.dest_email)}/drive/root:/${encodeURIComponent(child.name)}:/createUploadSession`
          : `/users/${encodeURIComponent(mapRow.dest_email)}/drive/items/${encodeURIComponent(destFolderId)}:/${encodeURIComponent(child.name)}:/createUploadSession`,
        { method: "POST", body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "replace" } }) },
      );
      const chunk = 5 * 1024 * 1024;
      for (let start = 0; start < bytes.length || bytes.length === 0; start += chunk) {
        const end = Math.min(start + chunk, bytes.length) - 1;
        const slice = bytes.subarray(start, end + 1);
        const put = await fetch(session.uploadUrl, {
          method: "PUT",
          headers: {
            "content-length": String(slice.length),
            "content-range": `bytes ${start}-${Math.max(end, 0)}/${bytes.length}`,
          },
          body: slice,
        });
        if (!put.ok && put.status !== 202 && put.status !== 201 && put.status !== 200) {
          const body = await put.text().catch(() => "");
          throw Object.assign(new Error(`OneDrive could not write ${child.name}.`), {
            fix: "Provision the destination OneDrive, check its quota, and shorten the path if Microsoft says the path is too long.",
            status: put.status,
            method: "PUT",
            path: "OneDrive upload session",
            body,
          });
        }
        if (bytes.length === 0) break;
      }
      await sql(
        `insert into watermarks (project_id, source_email, item_key, change_key, dest_id)
         values ($1, $2, $3, $4, $5)
         on conflict (project_id, source_email, item_key)
         do update set change_key = excluded.change_key, dest_id = excluded.dest_id`,
        [project.id, mapRow.source_email, `drive:${child.id}`, child.eTag || child.cTag || "", child.name],
      );
      counts.copied += 1;
      counts.bytesDone = (counts.bytesDone || 0) + bytes.length;
      if (counts.onBytes) await counts.onBytes(bytes.length, child.name);
    } catch (error) {
      counts.failed += 1;
      counts.lastError = { what: error.message, fix: error.fix || "Confirm OneDrive access, then retry this user." };
      if (counts.onError) await counts.onError(error, child.name);
    }
  }
}

export async function confirmUser(projectId, side, email) {
  try {
    const project = (await sql("select * from projects where id = $1", [projectId]))[0];
    if (side === "source" && project?.source_type === "exchange") {
      await confirmExchangeUser(projectId, email);
      await sql(
        "update mailbox_users set status = 'ok', error_what = '', error_fix = '', note = '' where project_id = $1 and side = $2 and email = $3",
        [projectId, side, email],
      );
      return { status: "ok" };
    }
    if (side === "source" && project?.source_type === "imap") {
      await confirmImapUser(projectId, email);
      await sql(
        "update mailbox_users set status = 'ok', error_what = '', error_fix = '', note = $4 where project_id = $1 and side = $2 and email = $3",
        [projectId, side, email, IMAP_SCOPE_NOTE],
      );
      return { status: "ok", note: IMAP_SCOPE_NOTE };
    }
    const connection = side === "destination" ? await microsoftConnectionFor(projectId, side) : await connectionFor(projectId, side);
    const token = await getToken(connection);
    const mailboxId = await mailboxIdFor(token, email);
    const folders = await graphPages(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/folders?$select=displayName,type,wellKnownName`);
    const types = new Set(folders.map((folder) => folder.type));
    if (![...types].some((type) => type === "IPF.Note" || !type)) {
      throw Object.assign(new Error("Mail folders could not be read."), { fix: "Grant mailbox read permission and confirm again." });
    }
    if (![...types].includes("IPF.Contact")) {
      throw Object.assign(new Error("Contact folders could not be read."), { fix: "Grant mailbox folder permission and confirm again." });
    }
    if (![...types].includes("IPF.Appointment")) {
      throw Object.assign(new Error("Calendar folders could not be read."), { fix: "Grant mailbox folder permission and confirm again." });
    }
    if (project?.include_onedrive && project.source_type === "microsoft365" && side === "source") {
      await graph(token, `/users/${encodeURIComponent(email)}/drive/root`);
    }
    if (side === "destination") {
      await graph(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/createImportSession`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    }
    await sql(
      "update mailbox_users set status = 'ok', error_what = '', error_fix = '', note = '' where project_id = $1 and side = $2 and email = $3",
      [projectId, side, email],
    );
    return { status: "ok" };
  } catch (error) {
    const what = error.message || "The connection check failed.";
    const fix = error.fix || "Check the connection settings and confirm again.";
    await sql(
      "update mailbox_users set status = 'bad', error_what = $4, error_fix = $5, note = '' where project_id = $1 and side = $2 and email = $3",
      [projectId, side, email, what, fix],
    );
    await writeLog(projectId, "", "error", errorEntry(error, { step: "confirm connection", side, user: email }));
    return { status: "bad", what, fix };
  }
}

export async function runUser(jobId, sourceEmail) {
  const job = (await sql("select * from jobs where id = $1", [jobId]))[0];
  const project = (await sql("select * from projects where id = $1", [job.project_id]))[0];
  const mapRow = (await sql("select * from job_users where job_id = $1 and source_email = $2", [jobId, sourceEmail]))[0];
  await sql("update job_users set status = 'running' where job_id = $1 and source_email = $2", [jobId, sourceEmail]);
  const progress = {
    bytesDone: Number(job.bytes_done) || 0,
    bytesTotal: Number(job.bytes_total) || 0,
    lastWrite: 0,
    async maybeWrite(detail, force = false) {
      const now = Date.now();
      if (!force && now - this.lastWrite < 15000) return;
      this.lastWrite = now;
      const percent = percentDone(this.bytesDone, this.bytesTotal);
      const line = `${sourceEmail}: ${formatBytes(this.bytesDone)} transferred` +
        (this.bytesTotal ? ` of ${formatBytes(this.bytesTotal)} (${percent})` : ". Source size is not available, so there is no percentage") +
        (detail ? `. ${detail}` : "");
      await sql(
        "update jobs set bytes_done = $2, bytes_total = $3, size_note = $4 where id = $1",
        [jobId, this.bytesDone, this.bytesTotal, this.sizeNote || ""],
      );
      await writeLog(project.id, jobId, "progress", { detail: line });
    },
  };
  const heartbeat = setInterval(() => {
    progress.maybeWrite("Still running", true).catch(() => {});
  }, 15000);
  try {
    if (project.source_type === "microsoft365") {
      const sourceToken = await getToken(await connectionFor(project.id, "source"));
      const sourceMailbox = await mailboxIdFor(sourceToken, mapRow.source_email);
      const measured = await measureMailbox(sourceToken, sourceMailbox, async (folderPath, bytes, items) => {
        await progress.maybeWrite(`Reading source size. ${folderPath} so far ${formatBytes(bytes)} across ${items} items`);
      });
      progress.sourceFolders = measured.folders;
      let driveBytes = 0;
      if (project.include_onedrive) {
        const drive = await graph(sourceToken, `/users/${encodeURIComponent(mapRow.source_email)}/drive`);
        driveBytes = Number(drive?.quota?.used) || 0;
      }
      progress.bytesTotal += measured.bytes + driveBytes;
      progress.sizeNote = "Microsoft 365 mailbox item sizes, plus OneDrive used size when OneDrive is included.";
      await writeLog(project.id, jobId, "progress", {
        detail: `Source size for ${sourceEmail}: mailbox ${formatBytes(measured.bytes)} across ${measured.items} items in ${measured.folderCount} folders` +
          (project.include_onedrive ? `, OneDrive ${formatBytes(driveBytes)}` : "") +
          `. This user's total is ${formatBytes(measured.bytes + driveBytes)}.`,
      });
      progress.sourceFolderCount = measured.folderCount;
    } else if (project.source_type === "exchange") {
      const measured = await measureExchangeMailbox(project.id, sourceEmail);
      if (measured.bytes) {
        progress.bytesTotal += measured.bytes;
        progress.sizeNote = `Exchange mailbox size from the server (${measured.source}).`;
        await writeLog(project.id, jobId, "progress", {
          detail: `Source size for ${sourceEmail}: ${formatBytes(measured.bytes)} from the Exchange ${measured.source}.`,
        });
      } else {
        progress.sizeNote = "The Exchange server did not report a mailbox size.";
        await writeLog(project.id, jobId, "progress", {
          detail: "The Exchange server did not report a mailbox size, so the transfer percentage is unavailable.",
        });
      }
    } else {
      progress.sizeNote = "IMAP does not report mailbox size.";
      await writeLog(project.id, jobId, "progress", {
        detail: "IMAP does not report mailbox size, so the transfer percentage is unavailable. Bytes transferred are shown instead.",
      });
    }
    await progress.maybeWrite(`Started ${sourceEmail}`, true);
    const mail = project.source_type === "exchange"
      ? await copyExchangeUser(project, job, mapRow, progress)
      : project.source_type === "imap"
        ? await copyImapUser(project, job, mapRow, progress)
        : await copyMailbox(project, job, mapRow, progress, progress.sourceFolders);
    let copied = mail.copied;
    let failed = mail.failed;
    let lastError = mail.lastError;
    if (project.include_onedrive && project.source_type === "microsoft365") {
      const sourceToken = await getToken(await connectionFor(project.id, "source"));
      const destToken = await getToken(await connectionFor(project.id, "destination"));
      const counts = {
        copied: 0,
        failed: 0,
        lastError: null,
        async onBytes(byteCount, name) {
          progress.bytesDone += byteCount;
          await progress.maybeWrite(`Copied OneDrive file ${name}`);
        },
        async onError(error, name) {
          await writeLog(project.id, jobId, "error", errorEntry(error, {
            step: "copy OneDrive file",
            user: sourceEmail,
            file: name,
          }));
        },
      };
      await copyDriveFolder(sourceToken, destToken, mapRow, "root", "root", job, project, counts);
      copied += counts.copied;
      failed += counts.failed;
      lastError = counts.lastError || lastError;
    }
    const status = mail.incomplete ? "incomplete" : failed > 0 ? "failed" : "done";
    await sql(
      "update job_users set status = $3, copied = $4, failed = $5, error_what = $6, error_fix = $7 where job_id = $1 and source_email = $2",
      [jobId, sourceEmail, status, copied, failed, lastError?.what || "", lastError?.fix || ""],
    );
    await progress.maybeWrite(`Finished ${sourceEmail}`, true);
  } catch (error) {
    await sql(
      "update job_users set status = 'failed', error_what = $3, error_fix = $4 where job_id = $1 and source_email = $2",
      [jobId, sourceEmail, error.message || "The copy failed.", error.fix || "Confirm both connections, then retry this user."],
    );
    await writeLog(project.id, jobId, "error", errorEntry(error, { step: "copy user", user: sourceEmail }));
    await progress.maybeWrite(`Stopped ${sourceEmail}`, true);
  } finally {
    clearInterval(heartbeat);
  }
  const remaining = await sql("select count(*)::int as n from job_users where job_id = $1 and status in ('waiting', 'running')", [jobId]);
  if ((remaining[0]?.n || 0) === 0) {
    const failures = await sql("select count(*)::int as n from job_users where job_id = $1 and status in ('failed', 'incomplete')", [jobId]);
    await sql("update jobs set status = $2 where id = $1", [jobId, (failures[0]?.n || 0) > 0 ? "failed" : "done"]);
  }
}
