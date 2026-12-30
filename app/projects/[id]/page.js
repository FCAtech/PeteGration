"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

function Mark({ status }) {
  return <span className={`mark ${status === "ok" ? "ok" : status === "bad" ? "bad" : ""}`} />;
}

export default function ProjectPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("source");
  const [error, setError] = useState("");
  const [job, setJob] = useState(null);
  const [logs, setLogs] = useState({ progressLog: "", errorLog: "", job: null });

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
    const response = await fetch(`/api/projects/${id}/connection`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        side,
        tenantId: form.get("tenantId"),
        clientId: form.get("clientId"),
        clientSecret: form.get("clientSecret"),
      }),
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

  async function discoverSource() {
    setError("");
    const response = await fetch(`/api/projects/${id}/discover`, { method: "POST" });
    const body = await response.json();
    if (!response.ok) {
      setError(`${body.error} ${body.fix || ""}`);
      await loadLogs();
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

  function transferSummary() {
    const current = logs.job;
    if (!current) return "No transfer has started.";
    const done = Number(current.bytes_done) || 0;
    const total = Number(current.bytes_total) || 0;
    const mb = (value) => value < 1024 * 1024 ? `${(value / 1024).toFixed(1)} KB` : value < 1024 * 1024 * 1024 ? `${(value / (1024 * 1024)).toFixed(1)} MB` : `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (!total) return `${mb(done)} transferred. Source size is not available yet, so there is no percentage.`;
    return `${mb(done)} transferred of ${mb(total)} (${Math.min(100, (done / total) * 100).toFixed(1)}%).`;
  }

  if (!data) return <main><p>{error || "Loading…"}</p></main>;

  const sideUsers = (data.users || []).filter((user) => user.side === tab);
  const connection = (data.connections || []).find((item) => item.side === (tab === "destination" ? "destination" : "source"));

  return (
    <main>
      <p><a href={`/customers/${data.customer.id}`}>{data.customer.name}</a></p>
      <h1>{data.project.name}</h1>
      <p>
        Source: {data.project.source_type}. Destination: Microsoft 365.
        {data.project.source_type === "microsoft365" ? ` OneDrive is ${data.project.include_onedrive ? "included" : "off"}.` : ""}
      </p>
      {data.project.source_type === "microsoft365" ? (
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
      <div className="tabs">
        {["source", "destination", "map", "run"].map((item) => (
          <button key={item} className={tab === item ? "active" : ""} onClick={() => setTab(item)}>{item}</button>
        ))}
      </div>
      {error ? <p className="error">{error}</p> : null}

      {tab === "source" || tab === "destination" ? (
        <section className="card">
          <h2>{tab === "source" ? "Source" : "Destination"}</h2>
          <p>Create an app registration in this tenant, grant admin consent, then paste the IDs. The secret is stored for this customer only and is not shown again.</p>
          <form onSubmit={(event) => saveConnection(tab, event)}>
            <div className="row">
              <input name="tenantId" placeholder="Tenant ID" defaultValue={connection?.tenant_id || ""} />
              <input name="clientId" placeholder="Client ID" defaultValue={connection?.client_id || ""} />
              <input name="clientSecret" type="password" placeholder={connection?.has_secret ? "Secret saved" : "Client secret"} />
              <button type="submit">Save connection</button>
            </div>
          </form>
          {tab === "source" && data.project.source_type === "microsoft365" ? (
            <div className="row" style={{ marginTop: 8 }}>
              <button onClick={discoverSource}>Find source mailboxes</button>
              <span>Loads user mailboxes and shared mailboxes from the source tenant.</span>
            </div>
          ) : null}
          {tab === "source" && data.project.source_type === "imap" ? (
            <p>IMAP cannot list mailboxes. Add each source address. Add the destination address separately if it is different.</p>
          ) : null}
          <form onSubmit={(event) => addUsers(tab, event)}>
            <textarea name="emails" rows={4} placeholder="One email address per line" style={{ width: "100%", marginTop: 8 }} />
            <button type="submit">Add addresses</button>
          </form>
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={() => confirmSide(tab)}>Confirm connection</button>
          </div>
          <ul className="list">
            {sideUsers.map((user) => (
              <li key={user.email}>
                <span>
                  <Mark status={user.status} />
                  <input
                    defaultValue={user.email}
                    aria-label={`${tab} email`}
                    onBlur={(event) => saveEmail(tab, user.email, event.target.value.trim().toLowerCase())}
                  />
                  {user.display_name ? ` ${user.display_name}` : ""}
                  {user.mailbox_kind === "shared" ? " · shared" : ""}
                </span>
                {user.status === "bad" ? <span><span className="error">{user.error_what}</span> <span className="fix">{user.error_fix}</span></span> : null}
              </li>
            ))}
          </ul>
          <h2>Error log</h2>
          <p>Copy this log and paste it when you ask for help. Secrets and tokens are removed.</p>
          <textarea className="log" readOnly rows={8} value={logs.errorLog} />
          <button className="secondary" onClick={() => copyText(logs.errorLog)}>Copy error log</button>
        </section>
      ) : null}

      {tab === "map" ? (
        <section className="card">
          <h2>Map users</h2>
          <p>The destination address can be different from the source address. Type it, or pick one already added on the destination tab.</p>
          {(data.users || []).filter((user) => user.side === "source").map((user) => {
            const current = (data.maps || []).find((item) => item.source_email === user.email)?.dest_email || "";
            return (
              <div className="row" key={user.email} style={{ marginBottom: 8 }}>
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
        <section className="card">
          <h2>Run</h2>
          <p>Pre-stage copies mail, contacts, and calendar items last changed more than 30 days ago, and OneDrive files when OneDrive is included. Full copies what is current and skips items that have not changed.</p>
          <div className="row">
            <button onClick={() => startJob("prestage")}>Pre-stage</button>
            <button onClick={() => startJob("full")}>Full</button>
          </div>
          {job ? (
            <ul className="list">
              {(job.users || []).map((user) => (
                <li key={user.source_email}>
                  <span>{user.source_email} → {user.dest_email}</span>
                  <span>{user.status}. Copied {user.copied}. Failed {user.failed}. {user.error_what} {user.error_fix}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p>{transferSummary()}</p>
          <h2>Transfer log</h2>
          <p>Updates about every 15 seconds while a copy runs, with the bytes transferred and the percentage when the source size is known.</p>
          <textarea className="log" readOnly rows={8} value={logs.progressLog} />
          <button className="secondary" onClick={() => copyText(logs.progressLog)}>Copy transfer log</button>
          <h2>Error log</h2>
          <p>Verbose errors for support. Secrets and tokens are removed. Copy this log and paste it when you ask for help.</p>
          <textarea className="log" readOnly rows={10} value={logs.errorLog} />
          <button className="secondary" onClick={() => copyText(logs.errorLog)}>Copy error log</button>
        </section>
      ) : null}
    </main>
  );
}
