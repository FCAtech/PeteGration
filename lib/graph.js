const GRAPH = "https://graph.microsoft.com/v1.0";

export function explainGraph(status, body, side) {
  const text = typeof body === "string" ? body : JSON.stringify(body ?? {});
  const code = body?.error?.code || body?.error || "";
  if (status === 400 || status === 401 || code === "invalid_client" || /invalid_client|AADSTS7000215|AADSTS700016|unauthorized_client/.test(text)) {
    return {
      what: "Microsoft sign-in was rejected.",
      fix: "Check the tenant ID, client ID, and client secret. If the secret expired, create a new one in the app registration and save it here.",
    };
  }
  if (status === 403 || /Authorization_RequestDenied|AccessDenied|Forbidden/i.test(text)) {
    return {
      what: `${side} refused the request.`,
      fix: "A Global Admin must grant admin consent for the app permissions, then confirm again.",
    };
  }
  if (status === 404 || /Request_ResourceNotFound|MailboxNotEnabledForRESTAPI|ErrorItemNotFound/i.test(text)) {
    return {
      what: `${side} could not find that mailbox.`,
      fix: "Check the email address. On the destination, license the user and wait until the mailbox exists.",
    };
  }
  if (status === 429 || status === 503) {
    return {
      what: "Microsoft asked the app to wait.",
      fix: "Wait for the retry, then run the step again. The app retries automatically during a copy.",
    };
  }
  return {
    what: `${side} returned an error (${status}).`,
    fix: "Read the Microsoft message, correct the connection or the mailbox, and confirm again.",
  };
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

const tokenCache = globalThis;

export function adminConsentUrl(tenantId, clientId) {
  const tenant = String(tenantId || "").trim();
  const client = String(clientId || "").trim();
  if (!tenant || !client) return "";
  return `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/adminconsent?client_id=${encodeURIComponent(client)}`;
}

export async function getToken(connection) {
  const cacheKey = `${connection.tenantId}\n${connection.clientId}\n${connection.clientSecret}`;
  tokenCache.graphTokens ??= new Map();
  const cached = tokenCache.graphTokens.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;

  const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(connection.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: connection.clientId,
      client_secret: connection.clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
  });
  const body = await readBody(response);
  if (!response.ok || !body.access_token) {
    const explained = explainGraph(response.status, body, "Microsoft sign-in");
    const error = new Error(explained.what);
    error.fix = explained.fix;
    error.status = response.status;
    error.body = body;
    error.path = "oauth2/v2.0/token";
    error.method = "POST";
    throw error;
  }
  const lifetimeMs = Math.max(60, Number(body.expires_in) || 3600) * 1000;
  tokenCache.graphTokens.set(cacheKey, { token: body.access_token, expiresAt: Date.now() + lifetimeMs });
  return body.access_token;
}

export async function graph(token, path, options = {}) {
  const url = path.startsWith("https://") ? path : `${GRAPH}${path}`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, {
      ...options,
      headers: {
        authorization: `Bearer ${token}`,
        ...(options.body ? { "content-type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    if (response.status === 429 || response.status === 503) {
      const wait = Number(response.headers.get("retry-after") || "2");
      await new Promise((resolve) => setTimeout(resolve, Math.min(wait, 20) * 1000));
      continue;
    }
    const body = options.raw ? null : await readBody(response);
    if (!response.ok) {
      const explained = explainGraph(response.status, body, "Microsoft 365");
      const error = new Error(explained.what);
      error.fix = explained.fix;
      error.status = response.status;
      error.body = body;
      error.path = path;
      error.method = options.method || "GET";
      throw error;
    }
    return options.raw ? response : body;
  }
  const error = new Error("Microsoft asked the app to wait.");
  error.fix = "Wait a minute, then run the step again.";
  error.status = 429;
  error.path = path;
  error.method = options.method || "GET";
  throw error;
}

export async function graphPages(token, path) {
  const items = [];
  let next = path;
  while (next) {
    const page = await graph(token, next);
    items.push(...(page.value || []));
    next = page["@odata.nextLink"] || "";
  }
  return items;
}

export async function mailboxIdFor(token, email) {
  const settings = await graph(token, `/users/${encodeURIComponent(email)}/settings/exchange`);
  if (!settings.primaryMailboxId) {
    const error = new Error("That user has no primary mailbox.");
    error.fix = "License the user and wait until the mailbox exists, then confirm again.";
    error.path = `/users/${encodeURIComponent(email)}/settings/exchange`;
    error.method = "GET";
    error.body = settings;
    throw error;
  }
  return settings.primaryMailboxId;
}
