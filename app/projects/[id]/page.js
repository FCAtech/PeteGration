"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import StatsPanel from "../../stats-panel.js";

const SOURCE_LABEL = {
  microsoft365: "Microsoft 365",
  exchange: "On-premises Exchange",
  imap: "IMAP",
};

const TAB_LABEL = {
  source: "Source",
  destination: "Destination",
  map: "Map",
  run: "Run",
};

function Mark({ status }) {
  const label = status === "ok" ? "Connected" : status === "bad" ? "Failed" : "Not checked";
  return (
    <span className={`status-pill ${status === "ok" ? "ok" : status === "bad" ? "bad" : ""}`}>
      <span className={`mark ${status === "ok" ? "ok" : status === "bad" ? "bad" : ""}`} aria-label={label} />
      {label}
    </span>
  );
}

function ProjectPage() {
  const { id } = useParams();
  const router = useRouter();
  const search = useSearchParams();
  const requestedTab = search.get("tab");
  const tab = TAB_LABEL[requestedTab] ? requestedTab : "source";
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [job, setJob] = useState(null);
  const [logs, setLogs] = useState({ progressLog: "", errorLog: "", job: null });
  const [stats, setStats] = useState(null);
  const [statsBusy, setStatsBusy] = useState(false);

  function setTab(next) {
    router.replace(`/projects/${id}?tab=${next}`, { scroll: false });
  }

  async function load() {
    const response = await fetch(`/api/projects/${id}`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not open the project.");
      return;
    }
    setData(body);
    await loadLogs();
  }

  async function loadLogs(jobId = "") {
    const response = await fetch(`/api/projects/${id}/logs${jobId ? `?job=${encodeURIComponent(jobId)}` : ""}`);
    const body = await response.json();
    if (!response.ok) return;
    setLogs({ progressLog: body.progressLog || "", errorLog: body.errorLog || "", job: body.job || null });
    if (body.job) {
      const status = await fetch(`/api/jobs/${body.job.id}`);
      if (status.ok) setJob(await status.json());
    }
  }

  useEffect(() => {
    load();
  }, [id]);

  async function saveConnection(side, event) {
    event.preventDefault();
    const form = new FormData(event.target);
    const sourceType = data.project.source_type;
    const payload = side === "destination" || sourceType === "microsoft365"
      ? {
          side,
          tenantId: form.get("tenantId"),
          clientId: form.get("clientId"),
          clientSecret: form.get("clientSecret"),
        }
      : sourceType === "exchange"
        ? {
            side,
            ewsUrl: form.get("ewsUrl"),
            username: form.get("username"),
            password: form.get("password"),
          }
        : {
            side,
            host: form.get("host"),
            port: form.get("port"),
            useSsl: form.get("useSsl") === "on",
          };
    const response = await fetch(`/api/projects/${id}/connection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    if (!response.ok) setError(`${body.error} ${body.fix || ""}`);
    else setError("");
    await load();
  }

  async function addUsers(side, event) {
    event.preventDefault();
    const form = new FormData(event.target);
    const response = await fetch(`/api/projects/${id}/users`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ side, emails: form.get("emails") }),
    });
    const body = await response.json();
    if (!response.ok) setError(`${body.error} ${body.fix || ""}`);
    event.target.reset();
    await load();
  }

  async function saveImapSecret(email, event) {
    event.preventDefault();
    const form = new FormData(event.target);
    const response = await fetch(`/api/projects/${id}/users`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email,
        username: form.get("username"),
        password: form.get("password"),
      }),
    });
    const body = await response.json();
    if (!response.ok) setError(`${body.error} ${body.fix || ""}`);
    else setError("");
    await load();
  }

  async function discoverSource() {
    setError("");
    const response = await fetch(`/api/projects/${id}/discover`, { method: "POST" });
    const body = await response.json();
    if (!response.ok) {
      setError(`${body.error} ${body.fix || ""}`);
      await loadLogs();
      await load();
      return;
    }
    await load();
  }

  async function saveEmail(side, email, nextEmail) {
    if (!nextEmail || nextEmail === email) return;
    const response = await fetch(`/api/projects/${id}/users`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ side, email, nextEmail }),
    });
    const body = await response.json();
    if (!response.ok) setError(`${body.error} ${body.fix || ""}`);
    await load();
  }

  async function confirmSide(side) {
    const users = (data.users || []).filter((user) => user.side === side);
    for (const user of users) {
      await fetch(`/api/projects/${id}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ side, email: user.email }),
      });
      await load();
    }
    await loadLogs();
  }

  async function saveMap(sourceEmail, destEmail) {
    await fetch(`/api/projects/${id}/maps`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceEmail, destEmail }),
    });
    await load();
  }

  async function startJob(mode) {
    setError("");
    const response = await fetch(`/api/projects/${id}/jobs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError(`${body.error} ${body.fix || ""}`);
      return;
    }
    setTab("run");
    const poll = setInterval(() => { loadLogs(body.id); }, 5000);
    let done = false;
    try {
      while (!done) {
        const tick = await fetch(`/api/jobs/${body.id}/run`, { method: "POST" });
        const tickBody = await tick.json();
        await loadLogs(body.id);
        done = Boolean(tickBody.done);
      }
    } finally {
      clearInterval(poll);
      await loadLogs(body.id);
      await load();
    }
  }

  function copyText(text) {
    navigator.clipboard.writeText(text || "");
  }

  function downloadLog(kind, format) {
    const jobId = logs.job?.id ? `&job=${encodeURIComponent(logs.job.id)}` : "";
    window.location.href = `/api/projects/${id}/logs?download=${kind}&format=${format}${jobId}`;
  }

  async function showStats() {
    setStatsBusy(true);
    const response = await fetch(`/api/projects/${id}/stats`);
    const body = await response.json();
    setStatsBusy(false);
    if (!response.ok) {
      setError(body.error || "Could not load savings.");
      return;
    }
    setStats(body);
  }

  function transferSummary() {
    const current = logs.job;
    if (!current) return "No transfer has started.";
    const done = Number(current.bytes_done) || 0;
    const total = Number(current.bytes_total) || 0;
    const mb = (value) => value < 1024 * 1024 ? `${(value / 1024).toFixed(1)} KB` : value < 1024 * 1024 * 1024 ? `${(value / (1024 * 1024)).toFixed(1)} MB` : `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (data.project.source_type === "imap") {
      return `${mb(done)} transferred. IMAP does not report mailbox size, so the percentage is unavailable.`;
    }
    if (!total) return `${mb(done)} transferred. Source size is not available yet, so there is no percentage.`;
    return `${mb(done)} transferred of ${mb(total)} (${Math.min(100, (done / total) * 100).toFixed(1)}%).`;
  }

  if (!data) return <main><p className="loading">{error || "Loading…"}</p></main>;

  const sideUsers = (data.users || []).filter((user) => user.side === tab);
  const connection = (data.connections || []).find((item) => item.side === (tab === "destination" ? "destination" : "source"));
  const sourceType = data.project.source_type;

  function connectionForm(side) {
    if (side === "destination" || sourceType === "microsoft365") {
      const consent = connection?.tenant_id && connection?.client_id
        ? `https://login.microsoftonline.com/${encodeURIComponent(connection.tenant_id)}/adminconsent?client_id=${encodeURIComponent(connection.client_id)}`
        : "";
      return (
        <form key={`${side}-${connection?.tenant_id || ""}-${connection?.client_id || ""}-${connection?.has_secret ? "saved" : "new"}`} className="stack" onSubmit={(event) => saveConnection(side, event)}>
          <p>Create a separate app registration in this tenant. Use application permissions and a client secret, not delegated user permissions. A Global Admin grants admin consent once. The secret is stored for this customer only and is not shown again.</p>
          <div className="fields">
            <label>Tenant ID
              <input name="tenantId" placeholder="Tenant ID" defaultValue={connection?.tenant_id || ""} />
            </label>
            <label>Client ID
              <input name="clientId" placeholder="Client ID" defaultValue={connection?.client_id || ""} />
            </label>
            <label>Client secret
              <input name="clientSecret" type="password" placeholder={connection?.has_secret ? "Secret saved" : "Client secret"} />
              <a href="/guide#microsoft-365-app-setup">Microsoft 365 app setup instructions</a>
            </label>
          </div>
          {consent ? (
            <p>
              <a href={consent} target="_blank" rel="noreferrer">Open the Microsoft admin-consent page for the saved tenant ID and client ID</a>
              . That page grants consent. It does not create the app registration, and it does not create or return the client secret.
            </p>
          ) : (
            <p>Save the tenant ID and client ID first. The admin-consent link is built only from those saved values.</p>
          )}
          <div><button type="submit">Save connection</button></div>
        </form>
      );
    }
    if (sourceType === "exchange") {
      return (
        <form key={`${side}-${connection?.host || ""}-${connection?.username || ""}-${connection?.has_secret ? "saved" : "new"}`} className="stack" onSubmit={(event) => saveConnection(side, event)}>
          <p>One Exchange service account is enough when that account has ApplicationImpersonation. Each user’s password is not required. Confirm opens each mailbox as that user. If the account can open only some mailboxes, confirm fails on the others and says to grant ApplicationImpersonation for those mailboxes. The service-account password is stored for this customer only and is not shown again.</p>
          <div className="fields">
            <label>EWS URL
              <input name="ewsUrl" placeholder="https://mail.example.com/EWS/Exchange.asmx" defaultValue={connection?.host || ""} />
            </label>
            <label>Username
              <input name="username" placeholder="DOMAIN\\migrate or migrate@example.com" defaultValue={connection?.username || ""} />
            </label>
            <label>Password
              <input name="password" type="password" placeholder={connection?.has_secret ? "Password saved" : "Password"} />
            </label>
          </div>
          <div><button type="submit">Save connection</button></div>
        </form>
      );
    }
    return (
      <form key={`${side}-${connection?.host || ""}-${connection?.port || ""}`} className="stack" onSubmit={(event) => saveConnection(side, event)}>
        <p>IMAP uses a server name and port. Each mailbox row asks for that user’s username and password. Confirm signs in with those credentials. IMAP cannot list mailboxes, so addresses stay manual.</p>
        <div className="fields">
          <label>IMAP server
            <input name="host" placeholder="imap.example.com" defaultValue={connection?.host || ""} />
          </label>
          <label>Port
            <input name="port" type="number" placeholder="993" defaultValue={connection?.port || 993} />
          </label>
          <label>TLS
            <select name="useSsl" defaultValue={connection?.use_ssl === false ? "off" : "on"}>
              <option value="on">Use TLS</option>
              <option value="off">No TLS</option>
            </select>
          </label>
        </div>
        <div><button type="submit">Save connection</button></div>
      </form>
    );
  }

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">{data.customer.name}</p>
          <h1>{data.project.name}</h1>
          <p className="lede">
            Source: {SOURCE_LABEL[sourceType] || sourceType}. Destination: Microsoft 365.
            {sourceType === "microsoft365" ? ` OneDrive is ${data.project.include_onedrive ? "included" : "off"}.` : " This source does not include OneDrive."}
          </p>
          <div className="meta-row">
            <span className="chip">{SOURCE_LABEL[sourceType] || sourceType}</span>
            <span className="chip">Microsoft 365</span>
            {sourceType === "microsoft365" ? <span className="chip">{data.project.include_onedrive ? "OneDrive included" : "OneDrive off"}</span> : null}
          </div>
        </div>
        {sourceType === "microsoft365" ? (
          <button
            className="secondary"
            onClick={async () => {
              await fetch(`/api/projects/${id}`, {
                method: "PATCH",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ includeOnedrive: !data.project.include_onedrive }),
              });
              await load();
            }}
          >
            {data.project.include_onedrive ? "Turn OneDrive off" : "Include OneDrive"}
          </button>
        ) : null}
      </div>
      <div className="tabs">
        {["source", "destination", "map", "run"].map((item) => (
          <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{TAB_LABEL[item]}</button>
        ))}
      </div>
      {error ? <div className="banner error">{error}</div> : null}

      {tab === "source" || tab === "destination" ? (
        <section className="card stack">
          <h2>{tab === "source" ? "Source" : "Destination"}</h2>
          {connectionForm(tab)}
          {tab === "source" && sourceType === "microsoft365" ? (
            <div className="row">
              <button onClick={discoverSource}>Find source mailboxes</button>
              <span>Loads user mailboxes and shared mailboxes from the source tenant.</span>
            </div>
          ) : null}
          {tab === "source" && sourceType === "exchange" ? (
            <div className="stack">
              <div className="row">
                <button onClick={discoverSource}>Find source mailboxes</button>
                <span>Asks the Exchange server for a mailbox list when the account is allowed to list them.</span>
              </div>
              {connection?.discover_note ? <p className="note">{connection.discover_note}</p> : <p>If listing is not available, add each source address by hand.</p>}
            </div>
          ) : null}
          {tab === "source" && sourceType === "imap" ? (
            <p className="note">IMAP cannot list mailboxes. Add each source address, then enter that mailbox username and password on its row. Add the destination address separately if it is different. IMAP copies mail only. Contacts and calendar are not on an IMAP source.</p>
          ) : null}
          <form className="stack" onSubmit={(event) => addUsers(tab, event)}>
            <label>Mailbox addresses
              <textarea name="emails" rows={4} placeholder="One email address per line" />
            </label>
            <div><button type="submit">Add addresses</button></div>
          </form>
          <div className="row">
            <button onClick={() => confirmSide(tab)}>Confirm connection</button>
          </div>
          <div className="mailbox-list">
            {sideUsers.length === 0 ? (
              <div className="empty">
                <strong>No addresses yet.</strong>
              </div>
            ) : null}
            {sideUsers.map((user) => (
              <div className="user-card" key={user.email}>
                <div className="user-row">
                  <div className="user-main">
                    <Mark status={user.status} />
                    <input
                      key={`${tab}-${user.email}`}
                      defaultValue={user.email}
                      aria-label={`${tab} email`}
                      onBlur={(event) => saveEmail(tab, user.email, event.target.value.trim().toLowerCase())}
                    />
                    {user.display_name ? <span>{user.display_name}</span> : null}
                    {user.mailbox_kind === "shared" ? <span className="chip">shared</span> : null}
                  </div>
                  {tab === "source" && sourceType === "imap" ? (
                    <form className="fields" onSubmit={(event) => saveImapSecret(user.email, event)}>
                      <p className="note">Enter this mailbox user’s username and password. Confirm signs in as this user.</p>
                      <label>This mailbox username
                        <input name="username" defaultValue={user.source_username || user.email} required />
                      </label>
                      <label>This mailbox password
                        <input name="password" type="password" placeholder={user.has_password ? "Password saved" : "This mailbox password"} />
                      </label>
                      <div><button type="submit" className="secondary">Save this mailbox username and password</button></div>
                    </form>
                  ) : null}
                  {user.note ? <p className="note">{user.note}</p> : null}
                  {user.status === "bad" ? <span><span className="error">{user.error_what}</span> <span className="fix">{user.error_fix}</span></span> : null}
                </div>
              </div>
            ))}
          </div>
          <h2>Error log</h2>
          <p>Copy this log or download it when you ask for help. Secrets and tokens are removed.</p>
          <textarea className="log" readOnly rows={8} value={logs.errorLog} />
          <div className="log-actions">
            <button className="secondary" onClick={() => copyText(logs.errorLog)}>Copy error log</button>
            <button className="secondary" onClick={() => downloadLog("error", "csv")}>Download error log CSV</button>
            <button className="secondary" onClick={() => downloadLog("error", "txt")}>Download error log text</button>
          </div>
        </section>
      ) : null}

      {tab === "map" ? (
        <section className="card">
          <h2>Map users</h2>
          <p>The destination address can be different from the source address. Type it, or pick one already added on the destination tab.</p>
          {(data.users || []).filter((user) => user.side === "source").length === 0 ? (
            <div className="empty">
              <strong>No source addresses to map.</strong>
            </div>
          ) : null}
          {(data.users || []).filter((user) => user.side === "source").map((user) => {
            const current = (data.maps || []).find((item) => item.source_email === user.email)?.dest_email || "";
            return (
              <div className="map-row" key={user.email}>
                <span>{user.email}{user.mailbox_kind === "shared" ? " · shared" : ""}</span>
                <input
                  list={`dest-${user.email}`}
                  defaultValue={current}
                  placeholder="Destination email"
                  onBlur={(event) => {
                    const destEmail = event.target.value.trim().toLowerCase();
                    if (destEmail) saveMap(user.email, destEmail);
                  }}
                />
                <datalist id={`dest-${user.email}`}>
                  {(data.users || []).filter((item) => item.side === "destination").map((item) => (
                    <option key={item.email} value={item.email} />
                  ))}
                </datalist>
              </div>
            );
          })}
        </section>
      ) : null}

      {tab === "run" ? (
        <>
          <section className="card stack">
            <h2>Run</h2>
            <p>
              {sourceType === "imap"
                ? "Pre-stage copies IMAP mail last changed more than 30 days ago. Full copies current mail and skips unchanged messages. Contacts and calendar are not on the IMAP source, so a user is not marked done after mail copy."
                : sourceType === "exchange"
                  ? "Pre-stage copies Exchange mail, contacts, and calendar items last changed more than 30 days ago. Full copies what is current and skips items that have not changed. Exchange does not include OneDrive."
                  : "Pre-stage copies mail, contacts, and calendar items last changed more than 30 days ago, and OneDrive files when OneDrive is included. Full copies what is current and skips items that have not changed."}
            </p>
            <div className="row">
              <button onClick={() => startJob("prestage")}>Pre-stage</button>
              <button onClick={() => startJob("full")}>Full</button>
            </div>
            {job ? (
              <div>
                {(job.users || []).map((user) => (
                  <div className="run-row" key={user.source_email}>
                    <strong>{user.source_email} → {user.dest_email}</strong>
                    <span>{user.status}. Copied {user.copied}. Failed {user.failed}. {user.error_what} {user.error_fix}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <p>{transferSummary()}</p>
            <h2>Transfer log</h2>
            <p>Updates about every 15 seconds while a copy runs, with the bytes transferred and the percentage when the source size is known.</p>
            <textarea className="log" readOnly rows={8} value={logs.progressLog} />
            <div className="log-actions">
              <button className="secondary" onClick={() => copyText(logs.progressLog)}>Copy transfer log</button>
              <button className="secondary" onClick={() => downloadLog("progress", "csv")}>Download transfer log CSV</button>
              <button className="secondary" onClick={() => downloadLog("progress", "txt")}>Download transfer log text</button>
            </div>
            <h2>Error log</h2>
            <p>Verbose errors for support. Secrets and tokens are removed. Copy this log or download it when you ask for help.</p>
            <textarea className="log" readOnly rows={10} value={logs.errorLog} />
            <div className="log-actions">
              <button className="secondary" onClick={() => copyText(logs.errorLog)}>Copy error log</button>
              <button className="secondary" onClick={() => downloadLog("error", "csv")}>Download error log CSV</button>
              <button className="secondary" onClick={() => downloadLog("error", "txt")}>Download error log text</button>
            </div>
          </section>
          <StatsPanel stats={stats} onShow={showStats} busy={statsBusy} />
        </>
      ) : null}
    </main>
  );
}

export default function ProjectRoute() {
  return (
    <Suspense fallback={<main><p className="loading">Loading…</p></main>}>
      <ProjectPage />
    </Suspense>
  );
}
