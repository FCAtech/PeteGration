"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import StatsPanel from "../../stats-panel.js";

const SOURCE_LABEL = {
  microsoft365: "Microsoft 365",
  exchange: "On-premises Exchange",
  imap: "IMAP",
};

export default function CustomerPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [name, setName] = useState("");
  const [sourceType, setSourceType] = useState("microsoft365");
  const [error, setError] = useState("");
  const [stats, setStats] = useState(null);
  const [statsBusy, setStatsBusy] = useState(false);

  async function load() {
    const response = await fetch(`/api/customers/${id}`);
    const body = await response.json();
    if (!response.ok) {
      setError([body.error || "Could not open the customer.", body.fix].filter(Boolean).join(" "));
      return;
    }
    setData(body);
  }

  useEffect(() => {
    load();
  }, [id]);

  async function createProject(event) {
    event.preventDefault();
    const response = await fetch("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ customerId: id, name, sourceType, includeOnedrive: sourceType === "microsoft365" }),
    });
    const body = await response.json();
    if (!response.ok) {
      setError([body.error || "Could not create the project.", body.fix].filter(Boolean).join(" "));
      return;
    }
    window.location.href = `/projects/${body.id}`;
  }

  async function showStats() {
    setStatsBusy(true);
    const response = await fetch(`/api/customers/${id}/stats`);
    const body = await response.json();
    setStatsBusy(false);
    if (!response.ok) {
      setError([body.error || "Could not load savings.", body.fix].filter(Boolean).join(" "));
      return;
    }
    setStats(body);
  }

  if (!data) return <main><p className="loading">{error || "Loading…"}</p></main>;

  return (
    <main>
      <div className="page-head">
        <div>
          <p className="eyebrow">Customer</p>
          <h1>{data.customer.name}</h1>
          <p className="lede">Create a project, then open it to set Source, Destination, Map, and Run.</p>
        </div>
      </div>
      <form className="card stack" onSubmit={createProject}>
        <h2>New project</h2>
        <div className="fields">
          <label>Project name
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Project name" />
          </label>
          <label>Source
            <select value={sourceType} onChange={(event) => setSourceType(event.target.value)}>
              <option value="microsoft365">Microsoft 365</option>
              <option value="exchange">On-premises Exchange</option>
              <option value="imap">IMAP</option>
            </select>
          </label>
        </div>
        <p>A Microsoft 365 project includes OneDrive by default. You can turn that off on the project. Exchange copies mail, contacts, and calendar. IMAP copies mail only. Contacts and calendar are not on an IMAP source.</p>
        <div><button type="submit">Create project</button></div>
      </form>
      {error ? <div className="banner error">{error}</div> : null}
      <section className="card">
        <h2>Projects</h2>
        {data.projects.length === 0 ? (
          <div className="empty">
            <strong>No projects yet.</strong>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {data.projects.map((project) => (
                <tr key={project.id}>
                  <td><a className="customer-link" href={`/projects/${project.id}`}>{project.name}</a></td>
                  <td><span className="chip">{SOURCE_LABEL[project.source_type] || project.source_type}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <StatsPanel stats={stats} onShow={showStats} busy={statsBusy} />
    </main>
  );
}
