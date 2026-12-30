"use client";

import { useEffect, useState } from "react";

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [viewer, setViewer] = useState("");
  const [error, setError] = useState("");

  async function load(query = q) {
    const response = await fetch(`/api/customers?q=${encodeURIComponent(query)}`);
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not load customers.");
      return;
    }
    setCustomers(data.customers || []);
    setViewer(data.viewer || "");
  }

  useEffect(() => {
    load("");
  }, []);

  async function createCustomer(event) {
    event.preventDefault();
    setError("");
    const response = await fetch("/api/customers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await response.json();
    if (!response.ok) {
      setError(data.error || "Could not create the customer.");
      return;
    }
    window.location.href = `/customers/${data.id}`;
  }

  return (
    <main>
      <h1>PeteGration</h1>
      <h2>Customers</h2>
      <p>Signed in as {viewer || "…"}. Choose a customer, or create one. Each customer’s connections and runs stay with that customer.</p>
      <form className="row" onSubmit={(event) => { event.preventDefault(); load(q); }}>
        <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search customers" />
        <button type="submit" className="secondary">Search</button>
      </form>
      <form className="row" onSubmit={createCustomer}>
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New customer name" />
        <button type="submit">Create customer</button>
      </form>
      {error ? <p className="error">{error}</p> : null}
      <ul className="list card">
        {customers.length === 0 ? <li>No customers yet.</li> : null}
        {customers.map((customer) => (
          <li key={customer.id}>
            <a href={`/customers/${customer.id}`}>{customer.name}</a>
          </li>
        ))}
      </ul>
    </main>
  );
}
