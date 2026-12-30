import { viewer, json } from "../../../../../lib/auth.js";
import { discoverSourceMailboxes } from "../../../../../lib/discover.js";
import { writeLog } from "../../../../../lib/log.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  try {
    const result = await discoverSourceMailboxes(id);
    return json(result);
  } catch (error) {
    await writeLog(id, "", "error", {
      step: "find source mailboxes",
      message: error.message || "Mailbox discovery failed.",
      fix: error.fix || "Save the source connection, grant User.Read.All and MailboxSettings.Read, and try again.",
      status: error.status || "",
      method: error.method || "",
      path: error.path || "",
      body: error.body || "",
      stack: error.stack || "",
    });
    return json({ error: error.message || "Mailbox discovery failed.", fix: error.fix || "Save the source connection, grant User.Read.All and MailboxSettings.Read, and try again." }, 400);
  }
}
