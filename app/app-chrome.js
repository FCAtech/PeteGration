"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { APP_VERSION, COPYRIGHT, PRODUCT_NAME } from "../lib/product.js";

const PROJECT_TABS = [
  { id: "source", label: "Source" },
  { id: "destination", label: "Destination" },
  { id: "map", label: "Map" },
  { id: "run", label: "Run" },
];

function ChromeInner({ children }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const [navOpen, setNavOpen] = useState(false);
  const [customer, setCustomer] = useState(null);
  const [project, setProject] = useState(null);

  const customerId = pathname.startsWith("/customers/") ? pathname.split("/")[2] : "";
  const projectId = pathname.startsWith("/projects/") ? pathname.split("/")[2] : "";
  const tab = PROJECT_TABS.some((item) => item.id === search.get("tab")) ? search.get("tab") : "source";

  useEffect(() => {
    setNavOpen(false);
  }, [pathname, tab]);

  useEffect(() => {
    let cancelled = false;
    async function loadContext() {
      setCustomer(null);
      setProject(null);
      if (customerId) {
        const response = await fetch(`/api/customers/${customerId}`);
        if (!response.ok || cancelled) return;
        const body = await response.json();
        if (!cancelled) setCustomer(body.customer || null);
      }
      if (projectId) {
        const response = await fetch(`/api/projects/${projectId}`);
        if (!response.ok || cancelled) return;
        const body = await response.json();
        if (!cancelled) {
          setProject(body.project || null);
          setCustomer(body.customer || null);
        }
      }
    }
    loadContext();
    return () => {
      cancelled = true;
    };
  }, [customerId, projectId]);

  const crumbs = useMemo(() => {
    const items = [{ href: "/", label: "Customers" }];
    if (customer) items.push({ href: `/customers/${customer.id}`, label: customer.name });
    if (project) items.push({ href: `/projects/${project.id}`, label: project.name });
    if (pathname.startsWith("/guide")) items.push({ href: "/guide", label: "Operator guide" });
    return items;
  }, [customer, project, pathname]);

  function openTab(next) {
    if (!projectId) return;
    router.replace(`/projects/${projectId}?tab=${next}`, { scroll: false });
  }

  return (
    <div className={`app-frame${navOpen ? " nav-open" : ""}`}>
      <button className="nav-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)} />
      <aside className="sidebar">
        <a className="brand" href="/">
          <span className="brand-mark">P</span>
          <span>
            <strong>{PRODUCT_NAME}</strong>
            <small>Version {APP_VERSION}</small>
          </span>
        </a>
        <nav className="side-nav" aria-label="Main">
          <p className="side-label">Workspace</p>
          <a href="/" className={pathname === "/" ? "active" : ""}>
            <span className="nav-dot" />
            Customers
          </a>
          <a href="/guide" className={pathname.startsWith("/guide") ? "active" : ""}>
            <span className="nav-dot" />
            Operator guide
          </a>
          {customer ? (
            <>
              <p className="side-label">Customer</p>
              <a href={`/customers/${customer.id}`} className={pathname.startsWith("/customers/") ? "active" : ""}>
                <span className="nav-dot" />
                {customer.name}
              </a>
            </>
          ) : null}
          {project ? (
            <>
              <p className="side-label">Project</p>
              {PROJECT_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item${tab === item.id && pathname.startsWith("/projects/") ? " active" : ""}`}
                  onClick={() => openTab(item.id)}
                >
                  <span className="nav-dot" />
                  {item.label}
                </button>
              ))}
            </>
          ) : null}
        </nav>
        <p className="side-foot">{COPYRIGHT}</p>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="row">
            <button type="button" className="menu-toggle secondary" onClick={() => setNavOpen(true)}>
              Menu
            </button>
            <nav className="crumbs" aria-label="Current location">
              {crumbs.map((item, index) => (
                <span key={`${item.href}-${item.label}`} className="crumb">
                  {index > 0 ? <span className="sep">/</span> : null}
                  {index === crumbs.length - 1 ? <strong>{item.label}</strong> : <a href={item.href}>{item.label}</a>}
                </span>
              ))}
            </nav>
          </div>
          <p className="top-meta">{COPYRIGHT}</p>
        </header>
        {children}
      </div>
    </div>
  );
}

export default function AppChrome({ children }) {
  return (
    <Suspense fallback={<div className="loading">Loading…</div>}>
      <ChromeInner>{children}</ChromeInner>
    </Suspense>
  );
}
