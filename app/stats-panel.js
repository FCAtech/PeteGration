"use client";

function money(value) {
  const amount = Number(value) || 0;
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toFixed(2)}`;
}

function bytes(value) {
  const size = Number(value) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function StatsPanel({ stats, onShow, busy }) {
  return (
    <section className="card">
      <h2>Migration savings</h2>
      <p>A migrated mailbox is counted at $17, the license figure for this console. Outbound Microsoft 365 upload is billed at $0.087 per GB, ignoring the free tier.</p>
      <button type="button" onClick={onShow} disabled={busy}>{busy ? "Loading savings…" : "Show savings"}</button>
      {stats ? (
        <div className="stats">
          <div className="stat"><span>Mailboxes migrated</span><strong>{stats.mailboxesMigrated}</strong></div>
          <div className="stat"><span>Data migrated</span><strong>{bytes(stats.bytesMigrated)}</strong></div>
          <div className="stat"><span>License total</span><strong>{money(stats.licenseTotal)}</strong></div>
          <div className="stat"><span>Egress cost</span><strong>{money(stats.egressCost)}</strong></div>
          <div className="stat"><span>Money saved</span><strong>{money(stats.savings)}</strong></div>
        </div>
      ) : null}
    </section>
  );
}
