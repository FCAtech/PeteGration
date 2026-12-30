import { sql } from "./db.js";
import { connectionFor } from "./store.js";
import { getToken, graph, graphPages, mailboxIdFor } from "./graph.js";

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

async function copyMailbox(project, job, mapRow) {
  const source = await connectionFor(project.id, "source");
  const dest = await connectionFor(project.id, "destination");
  const sourceToken = await getToken(source);
  const destToken = await getToken(dest);
  const sourceMailbox = await mailboxIdFor(sourceToken, mapRow.source_email);
  const destMailbox = await mailboxIdFor(destToken, mapRow.dest_email);
  const sourceFolders = await allFolders(sourceToken, sourceMailbox);
  const destFolders = await allFolders(destToken, destMailbox);
  const destByPath = new Map(destFolders.map((folder) => [folder.path.toLowerCase(), folder]));
  let copied = 0;
  let failed = 0;
  let lastError = null;

  for (const folder of sourceFolders) {
    const items = await graphPages(
      sourceToken,
      `/admin/exchange/mailboxes/${encodeURIComponent(sourceMailbox)}/folders/${encodeURIComponent(folder.id)}/items?$select=id,lastModifiedDateTime,changeKey,type`,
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
            lastError = {
              what: `A mailbox item in ${folder.displayName} could not be written.`,
              fix: "Open the destination mailbox, check quota and permissions, then retry this user.",
            };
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
        }
      } catch (error) {
        failed += batch.length;
        lastError = { what: error.message, fix: error.fix || "Confirm both connections, then retry this user." };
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
          throw Object.assign(new Error(`OneDrive could not write ${child.name}.`), {
            fix: "Provision the destination OneDrive, check its quota, and shorten the path if Microsoft says the path is too long.",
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
    } catch (error) {
      counts.failed += 1;
      counts.lastError = { what: error.message, fix: error.fix || "Confirm OneDrive access, then retry this user." };
    }
  }
}

export async function confirmUser(projectId, side, email) {
  try {
    const connection = await connectionFor(projectId, side);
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
    const project = (await sql("select * from projects where id = $1", [projectId]))[0];
    if (project?.include_onedrive && project.source_type === "microsoft365") {
      await graph(token, `/users/${encodeURIComponent(email)}/drive/root`);
    }
    if (side === "destination") {
      await graph(token, `/admin/exchange/mailboxes/${encodeURIComponent(mailboxId)}/createImportSession`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    }
    await sql(
      "update mailbox_users set status = 'ok', error_what = '', error_fix = '' where project_id = $1 and side = $2 and email = $3",
      [projectId, side, email],
    );
    return { status: "ok" };
  } catch (error) {
    const what = error.message || "The connection check failed.";
    const fix = error.fix || "Check the connection settings and confirm again.";
    await sql(
      "update mailbox_users set status = 'bad', error_what = $4, error_fix = $5 where project_id = $1 and side = $2 and email = $3",
      [projectId, side, email, what, fix],
    );
    return { status: "bad", what, fix };
  }
}

export async function runUser(jobId, sourceEmail) {
  const job = (await sql("select * from jobs where id = $1", [jobId]))[0];
  const project = (await sql("select * from projects where id = $1", [job.project_id]))[0];
  const mapRow = (await sql("select * from job_users where job_id = $1 and source_email = $2", [jobId, sourceEmail]))[0];
  await sql("update job_users set status = 'running' where job_id = $1 and source_email = $2", [jobId, sourceEmail]);
  try {
    const mail = await copyMailbox(project, job, mapRow);
    let copied = mail.copied;
    let failed = mail.failed;
    let lastError = mail.lastError;
    if (project.include_onedrive && project.source_type === "microsoft365") {
      const sourceToken = await getToken(await connectionFor(project.id, "source"));
      const destToken = await getToken(await connectionFor(project.id, "destination"));
      const counts = { copied: 0, failed: 0, lastError: null };
      await copyDriveFolder(sourceToken, destToken, mapRow, "root", "root", job, project, counts);
      copied += counts.copied;
      failed += counts.failed;
      lastError = counts.lastError || lastError;
    }
    const status = failed > 0 ? "failed" : "done";
    await sql(
      "update job_users set status = $3, copied = $4, failed = $5, error_what = $6, error_fix = $7 where job_id = $1 and source_email = $2",
      [jobId, sourceEmail, status, copied, failed, lastError?.what || "", lastError?.fix || ""],
    );
  } catch (error) {
    await sql(
      "update job_users set status = 'failed', error_what = $3, error_fix = $4 where job_id = $1 and source_email = $2",
      [jobId, sourceEmail, error.message || "The copy failed.", error.fix || "Confirm both connections, then retry this user."],
    );
  }
  const remaining = await sql("select count(*)::int as n from job_users where job_id = $1 and status in ('waiting', 'running')", [jobId]);
  if ((remaining[0]?.n || 0) === 0) {
    const failures = await sql("select count(*)::int as n from job_users where job_id = $1 and status = 'failed'", [jobId]);
    await sql("update jobs set status = $2 where id = $1", [jobId, (failures[0]?.n || 0) > 0 ? "failed" : "done"]);
  }
}
