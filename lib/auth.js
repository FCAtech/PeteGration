import { requireIdentity } from "../cursor/identity.js";

export async function viewer(request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  return identity;
}

export function json(data, status = 200) {
  return Response.json(data, { status, headers: { "cache-control": "private, no-store" } });
}
