function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fail(message, extra = {}) {
  const error = new Error(message);
  Object.assign(error, extra);
  return error;
}

function explainEws(status, body) {
  const text = String(body || "");
  if (status === 401 || /Unauthorized|Invalid credentials|ErrorAccessDenied/i.test(text)) {
    return {
      what: "The Exchange server rejected the account.",
      fix: "Check the Exchange username and password. The account must be allowed to open the mailbox, then confirm again.",
    };
  }
  if (status === 403 || /ErrorAccessDenied|ErrorImpersonateUserDenied|ErrorImpersonationFailed|ErrorImpersonationDenied/i.test(text)) {
    return {
      what: "The Exchange service account cannot open that mailbox.",
      fix: "Give the service account ApplicationImpersonation for that mailbox, then confirm again. Each user's password is not required when that role is in place. If the account can open only some mailboxes, confirm fails on the others until the role covers them.",
    };
  }
  if (status === 404 || /ErrorNonExistentMailbox|ErrorItemNotFound/i.test(text)) {
    return {
      what: "Exchange could not find that mailbox.",
      fix: "Check the email address on the Exchange server, then confirm again.",
    };
  }
  if (!status) {
    return {
      what: "The Exchange server could not be reached.",
      fix: "Publish EWS, check the EWS URL, and allow this app to reach that URL.",
    };
  }
  return {
    what: `Exchange returned an error (${status || "no status"}).`,
    fix: "Read the Exchange response, correct the EWS URL or the mailbox access, and confirm again.",
  };
}

function tag(xml, name) {
  const match = String(xml).match(new RegExp(`<(?:\\w+:)?${name}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "i"));
  return match ? match[1] : "";
}

function tags(xml, name) {
  const found = [];
  const pattern = new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "gi");
  let match;
  while ((match = pattern.exec(String(xml)))) found.push(match[1]);
  return found;
}

function attr(xml, name) {
  const match = String(xml).match(new RegExp(`\\b${name}="([^"]*)"`, "i"));
  return match ? match[1] : "";
}

function envelope(body, mailbox) {
  const impersonation = mailbox
    ? `<t:ExchangeImpersonation><t:ConnectingSID><t:SmtpAddress>${xmlEscape(mailbox)}</t:SmtpAddress></t:ConnectingSID></t:ExchangeImpersonation>`
    : "";
  return `<?xml version="1.0" encoding="utf-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:t="http://schemas.microsoft.com/exchange/services/2006/types" xmlns:m="http://schemas.microsoft.com/exchange/services/2006/messages">
  <soap:Header>
    <t:RequestServerVersion Version="Exchange2013" />
    ${impersonation}
  </soap:Header>
  <soap:Body>${body}</soap:Body>
</soap:Envelope>`;
}

export async function ewsCall(connection, body, { mailbox = "", path = "EWS" } = {}) {
  const url = connection.ewsUrl;
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "text/xml; charset=utf-8",
        authorization: `Basic ${Buffer.from(`${connection.username}:${connection.password}`).toString("base64")}`,
      },
      body: envelope(body, mailbox),
    });
  } catch (cause) {
    const explained = explainEws(0, cause.message);
    throw fail(explained.what, {
      fix: explained.fix,
      status: "",
      method: "POST",
      path: url,
      body: cause.message,
    });
  }
  const text = await response.text();
  const responseClass = attr(text, "ResponseClass");
  const responseCode = tag(text, "ResponseCode");
  if (!response.ok || responseClass === "Error" || (responseCode && responseCode !== "NoError")) {
    const explained = explainEws(response.status, `${responseCode} ${text}`);
    throw fail(explained.what, {
      fix: explained.fix,
      status: response.status,
      method: "POST",
      path: path || url,
      body: text.slice(0, 4000),
    });
  }
  return text;
}

function folderFromXml(xml) {
  return {
    id: attr(xml, "Id") || tag(xml, "FolderId") && attr(tag(xml, "FolderId") ? xml : xml, "Id"),
    folderId: attr(xml.match(/<(?:\w+:)?FolderId\b[^>]*>/i)?.[0] || "", "Id"),
    changeKey: attr(xml.match(/<(?:\w+:)?FolderId\b[^>]*>/i)?.[0] || "", "ChangeKey"),
    displayName: tag(xml, "DisplayName"),
    folderClass: tag(xml, "FolderClass"),
    totalCount: Number(tag(xml, "TotalCount") || 0),
    childFolderCount: Number(tag(xml, "ChildFolderCount") || 0),
    distinguished: "",
  };
}

function parseFolderId(xml) {
  const node = xml.match(/<(?:\w+:)?FolderId\b[^>]*\/?>/i)?.[0] || "";
  return { id: attr(node, "Id"), changeKey: attr(node, "ChangeKey") };
}

function parseItemId(xml) {
  const node = xml.match(/<(?:\w+:)?ItemId\b[^>]*\/?>/i)?.[0] || "";
  return { id: attr(node, "Id"), changeKey: attr(node, "ChangeKey") };
}

export async function getDistinguishedFolder(connection, mailbox, distinguished) {
  const xml = await ewsCall(
    connection,
    `<m:GetFolder>
      <m:FolderShape><t:BaseShape>Default</t:BaseShape>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="folder:DisplayName"/>
          <t:FieldURI FieldURI="folder:FolderClass"/>
          <t:FieldURI FieldURI="folder:TotalCount"/>
          <t:FieldURI FieldURI="folder:ChildFolderCount"/>
          <t:ExtendedFieldURI PropertyTag="0x0e08" PropertyType="Long"/>
        </t:AdditionalProperties>
      </m:FolderShape>
      <m:FolderIds>
        <t:DistinguishedFolderId Id="${xmlEscape(distinguished)}">
          <t:Mailbox><t:EmailAddress>${xmlEscape(mailbox)}</t:EmailAddress></t:Mailbox>
        </t:DistinguishedFolderId>
      </m:FolderIds>
    </m:GetFolder>`,
    { mailbox, path: `GetFolder ${distinguished}` },
  );
  const folderXml = tags(xml, "Folder")[0] || tags(xml, "CalendarFolder")[0] || tags(xml, "ContactsFolder")[0] || xml;
  const ids = parseFolderId(folderXml);
  const sizeMatch = folderXml.match(/<(?:\w+:)?ExtendedProperty>[\s\S]*?PropertyTag="0x0?e08"[\s\S]*?<(?:\w+:)?Value>(\d+)<\/(?:\w+:)?Value>/i)
    || folderXml.match(/<(?:\w+:)?Value>(\d+)<\/(?:\w+:)?Value>/i);
  return {
    id: ids.id,
    changeKey: ids.changeKey,
    displayName: tag(folderXml, "DisplayName") || distinguished,
    folderClass: tag(folderXml, "FolderClass"),
    totalCount: Number(tag(folderXml, "TotalCount") || 0),
    childFolderCount: Number(tag(folderXml, "ChildFolderCount") || 0),
    size: sizeMatch ? Number(sizeMatch[1]) : 0,
    path: distinguished,
  };
}

export async function confirmExchangeMailbox(connection, email) {
  await getDistinguishedFolder(connection, email, "inbox");
  await getDistinguishedFolder(connection, email, "contacts");
  await getDistinguishedFolder(connection, email, "calendar");
  return { status: "ok" };
}

export async function exchangeMailboxSize(connection, email) {
  const root = await getDistinguishedFolder(connection, email, "msgfolderroot");
  if (root.size) return { bytes: root.size, source: "extended message size" };
  const parts = [];
  for (const name of ["inbox", "contacts", "calendar", "sentitems", "deleteditems"]) {
    try {
      parts.push(await getDistinguishedFolder(connection, email, name));
    } catch {
      // A missing well-known folder is not a size failure by itself.
    }
  }
  const bytes = parts.reduce((sum, folder) => sum + (folder.size || 0), 0);
  if (bytes) return { bytes, source: "folder extended message size" };
  return { bytes: 0, source: "" };
}

async function findChildFolders(connection, mailbox, parentId) {
  const xml = await ewsCall(
    connection,
    `<m:FindFolder Traversal="Deep">
      <m:FolderShape>
        <t:BaseShape>Default</t:BaseShape>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="folder:DisplayName"/>
          <t:FieldURI FieldURI="folder:FolderClass"/>
          <t:FieldURI FieldURI="folder:ChildFolderCount"/>
          <t:FieldURI FieldURI="folder:ParentFolderId"/>
        </t:AdditionalProperties>
      </m:FolderShape>
      <m:ParentFolderIds>
        <t:FolderId Id="${xmlEscape(parentId)}" />
      </m:ParentFolderIds>
    </m:FindFolder>`,
    { mailbox, path: "FindFolder" },
  );
  return tags(xml, "Folder").concat(tags(xml, "CalendarFolder"), tags(xml, "ContactsFolder")).map((folderXml) => {
    const ids = parseFolderId(folderXml);
    return {
      id: ids.id,
      changeKey: ids.changeKey,
      displayName: tag(folderXml, "DisplayName") || "Folder",
      folderClass: tag(folderXml, "FolderClass") || "IPF.Note",
      childFolderCount: Number(tag(folderXml, "ChildFolderCount") || 0),
    };
  });
}

export async function listExchangeFolders(connection, email) {
  const root = await getDistinguishedFolder(connection, email, "msgfolderroot");
  const children = root.id ? await findChildFolders(connection, email, root.id) : [];
  return children.map((folder) => ({
    ...folder,
    path: folder.displayName,
    type: folder.folderClass || "IPF.Note",
  }));
}

export async function listExchangeItems(connection, email, folderId) {
  const items = [];
  let offset = 0;
  for (;;) {
    const xml = await ewsCall(
      connection,
      `<m:FindItem Traversal="Shallow">
        <m:ItemShape>
          <t:BaseShape>IdOnly</t:BaseShape>
          <t:AdditionalProperties>
            <t:FieldURI FieldURI="item:LastModifiedTime"/>
            <t:FieldURI FieldURI="item:Size"/>
            <t:FieldURI FieldURI="item:ItemClass"/>
            <t:FieldURI FieldURI="item:Subject"/>
          </t:AdditionalProperties>
        </m:ItemShape>
        <m:IndexedPageItemView MaxEntriesReturned="100" Offset="${offset}" BasePoint="Beginning" />
        <m:ParentFolderIds><t:FolderId Id="${xmlEscape(folderId)}" /></m:ParentFolderIds>
      </m:FindItem>`,
      { mailbox: email, path: "FindItem" },
    );
    const found = tags(xml, "Message")
      .concat(tags(xml, "Contact"), tags(xml, "CalendarItem"), tags(xml, "Item"))
      .map((itemXml) => {
        const ids = parseItemId(itemXml);
        return {
          id: ids.id,
          changeKey: ids.changeKey,
          lastModified: tag(itemXml, "LastModifiedTime"),
          size: Number(tag(itemXml, "Size") || 0),
          itemClass: tag(itemXml, "ItemClass"),
          subject: tag(itemXml, "Subject"),
        };
      })
      .filter((item) => item.id);
    items.push(...found);
    const includesLast = /IncludesLastItemInRange="true"/i.test(xml);
    if (includesLast || found.length === 0) break;
    offset += found.length;
  }
  return items;
}

export async function getExchangeMime(connection, email, itemId) {
  const xml = await ewsCall(
    connection,
    `<m:GetItem>
      <m:ItemShape>
        <t:BaseShape>IdOnly</t:BaseShape>
        <t:IncludeMimeContent>true</t:IncludeMimeContent>
        <t:AdditionalProperties>
          <t:FieldURI FieldURI="item:LastModifiedTime"/>
          <t:FieldURI FieldURI="item:Size"/>
          <t:FieldURI FieldURI="item:Subject"/>
          <t:FieldURI FieldURI="item:ItemClass"/>
        </t:AdditionalProperties>
      </m:ItemShape>
      <m:ItemIds><t:ItemId Id="${xmlEscape(itemId)}" /></m:ItemIds>
    </m:GetItem>`,
    { mailbox: email, path: "GetItem" },
  );
  const mime = tag(xml, "MimeContent");
  return {
    mime: mime ? Buffer.from(mime.replace(/\s+/g, ""), "base64") : Buffer.alloc(0),
    subject: tag(xml, "Subject"),
    itemClass: tag(xml, "ItemClass"),
    lastModified: tag(xml, "LastModifiedTime"),
    size: Number(tag(xml, "Size") || 0),
    xml,
  };
}

export async function exportExchangeItem(connection, email, itemId, changeKey) {
  const xml = await ewsCall(
    connection,
    `<m:ExportItems>
      <m:ItemIds><t:ItemId Id="${xmlEscape(itemId)}" ChangeKey="${xmlEscape(changeKey || "")}" /></m:ItemIds>
    </m:ExportItems>`,
    { mailbox: email, path: "ExportItems" },
  );
  return tag(xml, "Data");
}

export async function listExchangeMailboxes(connection) {
  try {
    const xml = await ewsCall(
      connection,
      `<m:GetSearchableMailboxes />`,
      { path: "GetSearchableMailboxes" },
    );
    const found = tags(xml, "SearchableMailbox").map((row) => ({
      email: String(tag(row, "SmtpAddress") || "").trim().toLowerCase(),
      displayName: tag(row, "DisplayName") || "",
      kind: "user",
    })).filter((row) => row.email.includes("@"));
    if (found.length) return { mailboxes: found, note: "" };
  } catch (error) {
    const searchableError = error;
    try {
      const xml = await ewsCall(
        connection,
        `<m:ResolveNames ReturnFullContactData="false" SearchScope="ActiveDirectory">
          <m:UnresolvedEntry>SMTP:</m:UnresolvedEntry>
        </m:ResolveNames>`,
        { path: "ResolveNames" },
      );
      const found = tags(xml, "Mailbox").map((row) => ({
        email: String(tag(row, "EmailAddress") || "").trim().toLowerCase(),
        displayName: tag(row, "Name") || "",
        kind: "user",
      })).filter((row) => row.email.includes("@"));
      if (found.length) return { mailboxes: found, note: "" };
    } catch (resolveError) {
      return {
        mailboxes: [],
        note: `This Exchange server did not list mailboxes. ${searchableError.message} Enter each source address by hand. ${searchableError.fix || ""}`.trim(),
        error: resolveError,
      };
    }
    return {
      mailboxes: [],
      note: `This Exchange server did not list mailboxes. ${searchableError.message} Enter each source address by hand.`,
      error: searchableError,
    };
  }
  return {
    mailboxes: [],
    note: "This Exchange server did not return a mailbox list. Enter each source address by hand.",
  };
}
