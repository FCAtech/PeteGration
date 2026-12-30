import { viewer, json } from "../../../../../lib/auth.js";
import { discoverSourceMailboxes } from "../../../../../lib/discover.js";

export async function POST(request, { params }) {
  const identity = await viewer(request);
  if (identity instanceof Response) return identity;
  const { id } = await params;
  try {
    const result = await discoverSourceMailboxes(id);
    return json(result);
  } catch (error) {
    return json({ error: error.message || "Mailbox discovery failed.", fix: error.fix || "Save the source connection, grant User.Read.All and MailboxSettings.Read, and try again." }, 400);
  }
}
