import net from "node:net";
import tls from "node:tls";

function fail(message, extra = {}) {
  const error = new Error(message);
  Object.assign(error, extra);
  return error;
}

function explainImap(message, extra = {}) {
  const text = String(message || "");
  if (/auth|login|invalid credentials|authentication failed|no password/i.test(text)) {
    return {
      what: "The IMAP server rejected the mailbox password.",
      fix: "Update that user's IMAP username and password, save them, and confirm again.",
    };
  }
  if (/certificate|SSL|TLS/i.test(text)) {
    return {
      what: "The IMAP TLS connection failed.",
      fix: "Check the IMAP server name, port, and whether the server expects TLS, then confirm again.",
    };
  }
  return {
    what: extra.what || "The IMAP server could not be reached.",
    fix: extra.fix || "Check the IMAP server name and port, publish the server if needed, and confirm again.",
  };
}

class ImapSession {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.tag = 0;
    this.waiters = [];
    socket.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.flush();
    });
    socket.on("error", (error) => this.failWaiters(error));
    socket.on("close", () => this.failWaiters(fail("The IMAP connection closed.", { fix: "Confirm the IMAP server is reachable, then try again." })));
  }

  failWaiters(error) {
    const waiters = this.waiters.splice(0);
    for (const waiter of waiters) waiter.reject(error);
  }

  flush() {
    while (this.waiters.length) {
      const waiter = this.waiters[0];
      const result = waiter.tryRead(this.buffer);
      if (!result) return;
      this.buffer = result.rest;
      this.waiters.shift();
      waiter.resolve(result.value);
    }
  }

  readUntil(predicate) {
    return new Promise((resolve, reject) => {
      const tryRead = (buffer) => {
        const found = predicate(buffer);
        if (!found) return null;
        return found;
      };
      const ready = tryRead(this.buffer);
      if (ready) {
        this.buffer = ready.rest;
        resolve(ready.value);
        return;
      }
      this.waiters.push({ tryRead, resolve, reject });
    });
  }

  async readGreeting() {
    return this.readUntil((buffer) => {
      const text = buffer.toString("utf8");
      const end = text.indexOf("\r\n");
      if (end === -1) return null;
      return { value: text.slice(0, end), rest: buffer.subarray(end + 2) };
    });
  }

  nextTag() {
    this.tag += 1;
    return `A${this.tag}`;
  }

  async command(line) {
    const tag = this.nextTag();
    this.socket.write(`${tag} ${line}\r\n`);
    const collected = [];
    for (;;) {
      const piece = await this.readUntil((buffer) => readImapPiece(buffer));
      collected.push(piece);
      if (piece.kind === "done" && piece.tag === tag) {
        const text = collected.map((item) => item.text || "").join("");
        if (piece.status !== "OK") {
          throw fail(piece.text || "The IMAP command failed.", {
            status: piece.status,
            method: "IMAP",
            path: line.split(" ")[0],
            body: text.slice(0, 4000),
          });
        }
        return { text, pieces: collected, status: piece.status };
      }
    }
  }
}

function readImapPiece(buffer) {
  const text = buffer.toString("binary");
  const literal = text.match(/\{(\d+)\}\r\n/);
  const lineEnd = text.indexOf("\r\n");
  if (literal && (lineEnd === -1 || literal.index <= lineEnd)) {
    const start = literal.index + literal[0].length;
    const size = Number(literal[1]);
    if (buffer.length < start + size) return null;
    const after = buffer.subarray(start + size);
    const afterText = after.toString("binary");
    const restEnd = afterText.indexOf("\r\n");
    if (restEnd === -1) return null;
    const consumed = start + size + restEnd + 2;
    return {
      value: {
        kind: "literal",
        text: buffer.subarray(0, consumed).toString("binary"),
        literal: buffer.subarray(start, start + size),
      },
      rest: buffer.subarray(consumed),
    };
  }
  if (lineEnd === -1) return null;
  const line = text.slice(0, lineEnd);
  const done = line.match(/^(A\d+) (OK|NO|BAD)(?: (.*))?$/i);
  return {
    value: done
      ? { kind: "done", tag: done[1], status: done[2].toUpperCase(), text: `${line}\r\n` }
      : { kind: "line", text: `${line}\r\n` },
    rest: buffer.subarray(lineEnd + 2),
  };
}

function connectSocket(connection) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      const explained = explainImap(error.message);
      reject(fail(explained.what, {
        fix: explained.fix,
        status: "",
        method: "IMAP",
        path: `${connection.host}:${connection.port}`,
        body: error.message,
      }));
    };
    if (connection.useSsl) {
      const socket = tls.connect({ host: connection.host, port: connection.port, servername: connection.host, rejectUnauthorized: false }, () => resolve(socket));
      socket.setTimeout(20000, () => socket.destroy(new Error("The IMAP connection timed out.")));
      socket.on("error", onError);
    } else {
      const socket = net.connect({ host: connection.host, port: connection.port }, () => resolve(socket));
      socket.setTimeout(20000, () => socket.destroy(new Error("The IMAP connection timed out.")));
      socket.on("error", onError);
    }
  });
}

export async function withImap(connection, username, password, worker) {
  const socket = await connectSocket(connection);
  const session = new ImapSession(socket);
  try {
    const greeting = await session.readGreeting();
    if (!/^\* (OK|PREAUTH)/i.test(greeting)) {
      throw fail("The IMAP server did not greet the connection.", {
        fix: "Check the IMAP server name and port, then confirm again.",
        path: `${connection.host}:${connection.port}`,
        body: greeting,
      });
    }
    if (!connection.useSsl) {
      try {
        await session.command("STARTTLS");
        await new Promise((resolve, reject) => {
          const secure = tls.connect({ socket, servername: connection.host, rejectUnauthorized: false }, resolve);
          secure.on("error", reject);
          session.socket = secure;
        });
      } catch {
        // Some servers do not offer STARTTLS. Continue on the plain connection when TLS is off.
      }
    }
    try {
      await session.command(`LOGIN ${quote(username)} ${quote(password)}`);
    } catch (error) {
      const explained = explainImap(error.body || error.message);
      throw fail(explained.what, { ...error, fix: explained.fix });
    }
    return await worker(session);
  } finally {
    try { await session.command("LOGOUT"); } catch { /* The server may already have closed. */ }
    socket.end();
  }
}

function quote(value) {
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export async function confirmImapMailbox(connection, username, password) {
  await withImap(connection, username, password, async (session) => {
    await session.command("SELECT INBOX");
  });
  return { status: "ok" };
}

function parseListLine(line) {
  const match = line.match(/^\* LIST \((.*?)\) (?:"[^"]*"|NIL) (.+)$/i);
  if (!match) return null;
  let name = match[2].trim();
  if (name.startsWith("\"") && name.endsWith("\"")) name = name.slice(1, -1).replace(/\\"/g, "\"");
  const flags = match[1].toLowerCase();
  if (flags.includes("\\noselect")) return null;
  return { name, flags };
}

export async function listImapFolders(connection, username, password) {
  return withImap(connection, username, password, async (session) => {
    const listed = await session.command('LIST "" "*"');
    return listed.pieces
      .map((piece) => parseListLine((piece.text || "").trim()))
      .filter(Boolean);
  });
}

function messageMeta(uid, header, literal) {
  return {
    uid,
    size: Number(header.match(/RFC822\.SIZE (\d+)/i)?.[1] || literal?.length || 0),
    internalDate: header.match(/INTERNALDATE "([^"]+)"/i)?.[1] || "",
    mime: literal || Buffer.alloc(0),
  };
}

export async function listImapMessages(connection, username, password, folder) {
  return withImap(connection, username, password, async (session) => listImapMessagesOn(session, folder, true));
}

async function listImapMessagesOn(session, folder, includeBody) {
  await session.command(`SELECT ${quote(folder)}`);
  const search = await session.command("UID SEARCH ALL");
  const ids = (search.text.match(/^\* SEARCH(.*)$/im)?.[1] || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const messages = [];
  for (const uid of ids) {
    const fields = includeBody ? "UID RFC822.SIZE INTERNALDATE BODY.PEEK[]" : "UID RFC822.SIZE INTERNALDATE";
    const fetched = await session.command(`UID FETCH ${uid} (${fields})`);
    const literal = fetched.pieces.find((piece) => piece.literal)?.literal || Buffer.alloc(0);
    messages.push(messageMeta(uid, fetched.text, includeBody ? literal : Buffer.alloc(0)));
  }
  return messages;
}

export async function fetchImapMessage(session, uid) {
  const fetched = await session.command(`UID FETCH ${uid} (UID RFC822.SIZE INTERNALDATE BODY.PEEK[])`);
  const literal = fetched.pieces.find((piece) => piece.literal)?.literal || Buffer.alloc(0);
  return messageMeta(uid, fetched.text, literal);
}

export async function listImapFoldersOn(session) {
  const listed = await session.command('LIST "" "*"');
  return listed.pieces
    .map((piece) => parseListLine((piece.text || "").trim()))
    .filter(Boolean);
}

export async function listImapMessageMeta(session, folder) {
  return listImapMessagesOn(session, folder, false);
}
