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
      <h1>Customers</h1>
      <p className="lede">Signed in as {viewer || "…"}. Choose a customer, or create one. Each customer’s connections and runs stay with that customer.</p>
      <section className="card">
        <h2>Find a customer</h2>
        <form className="row" onSubmit={(event) => { event.preventDefault(); load(q); }}>
          <label style={{ flex: 1 }}>Search
            <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search customers" />
          </label>
          <button type="submit" className="secondary">Search</button>
        </form>
      </section>
      <section className="card">
        <h2>Create a customer</h2>
        <form className="row" onSubmit={createCustomer}>
          <label style={{ flex: 1 }}>Customer name
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New customer name" />
          </label>
          <button type="submit">Create customer</button>
        </form>
      </section>
      {error ? <p className="error">{error}</p> : null}
      <section className="card">
        <h2>Customer list</h2>
        <ul className="list">
          {customers.length === 0 ? <li>No customers yet.</li> : null}
          {customers.map((customer) => (
            <li key={customer.id}>
              <a className="customer-link" href={`/customers/${customer.id}`}>{customer.name}</a>
              <span>Open customer</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
