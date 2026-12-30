"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

export default function CustomerPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [name, setName] = useState("");
  const [sourceType, setSourceType] = useState("microsoft365");
  const [error, setError] = useState("");

  async function load() {
    const response = await fetch(`/api/customers/${id}`);
    const body = await response.json();
    if (!response.ok) {
      setError(body.error || "Could not open the customer.");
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
      setError(body.error || "Could not create the project.");
      return;
    }
    window.location.href = `/projects/${body.id}`;
  }

  if (!data) return <main><p>{error || "Loading…"}</p></main>;

  return (
    <main>
      <p><a href="/">Customers</a></p>
      <h1>{data.customer.name}</h1>
      <form className="card" onSubmit={createProject}>
        <h2>New project</h2>
        <div className="row">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Project name" />
          <select value={sourceType} onChange={(event) => setSourceType(event.target.value)}>
            <option value="microsoft365">Microsoft 365</option>
            <option value="exchange">On-premises Exchange</option>
            <option value="imap">IMAP</option>
          </select>
          <button type="submit">Create project</button>
        </div>
        <p>A Microsoft 365 project includes OneDrive by default. You can turn that off on the project.</p>
      </form>
      {error ? <p className="error">{error}</p> : null}
      <ul className="list card">
        {data.projects.length === 0 ? <li>No projects yet.</li> : null}
        {data.projects.map((project) => (
          <li key={project.id}>
            <a href={`/projects/${project.id}`}>{project.name}</a>
            <span>{project.source_type}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
