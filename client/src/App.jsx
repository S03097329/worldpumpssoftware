import { useEffect, useState } from "react";
import { api } from "./api.js";
import { Account } from "./account.jsx";
import { Bills } from "./bills.jsx";
import { CustomerDetail, Customers } from "./customers.jsx";
import { Dashboard } from "./dashboard.jsx";
import { ImportPage } from "./importpage.jsx";
import { Login } from "./login.jsx";
import { DispatchPreview, InvoicePreview, PrintCenter, StatementPreview } from "./printpage.jsx";
import { Services } from "./services.jsx";
import { BillForm, CustomerForm, Drawer, Icon, ServiceForm } from "./ui.jsx";

const NAV = [
  ["dashboard", "Dashboard", "home", "#/"],
  ["customers", "Customers", "people", "#/customers"],
  ["services", "Service log", "clipboard", "#/services"],
  ["bills", "Bills", "bill", "#/bills"],
  ["import", "Import & export", "import", "#/import"],
  ["print-center", "Print center", "print", "#/print"],
  ["account", "Account", "user", "#/account"],
];

function readRoute() {
  const raw = (window.location.hash || "#/").replace(/^#/, "") || "/";
  const [path, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean);
  const q = params.get("q") || "";
  if (!parts.length) return { page: "dashboard", q };
  if (parts[0] === "customers" && parts[1]) return { page: "customer", id: decodeURIComponent(parts[1]), q };
  if (parts[0] === "customers") return { page: "customers", q };
  if (parts[0] === "services") return { page: "services", q };
  if (parts[0] === "bills") return { page: "bills", q };
  if (parts[0] === "import") return { page: "import", q };
  if (parts[0] === "print" && parts[1] === "invoice" && parts[2]) return { page: "print", doc: "invoice", id: parts[2], q };
  if (parts[0] === "print" && parts[1] === "statement" && parts[2]) return { page: "print", doc: "statement", id: decodeURIComponent(parts[2]), q };
  if (parts[0] === "print" && parts[1] === "dispatch") return { page: "print", doc: "dispatch", q };
  if (parts[0] === "print") return { page: "print-center", q };
  if (parts[0] === "account") return { page: "account", q };
  return { page: "dashboard", q };
}

export function App() {
  const [route, setRoute] = useState(readRoute);
  const [meta, setMeta] = useState(null);
  const [drawer, setDrawer] = useState(null);
  const [toast, setToast] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState("");
  const [session, setSession] = useState({ ready: false, user: null, needsSetup: false });

  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      setDrawer(null);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") setDrawer(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function loadMeta() {
    api("/api/meta").then(setMeta).catch(() => {});
  }
  useEffect(() => {
    if (session.user) loadMeta();
  }, [refreshKey, session.user]);

  useEffect(() => {
    let live = true;
    api("/api/auth/status")
      .then((data) => { if (live) setSession({ ready: true, user: data.user, needsSetup: data.needsSetup }); })
      .catch(() => { if (live) setSession({ ready: true, user: null, needsSetup: false }); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setSession((current) => ({ ...current, user: null }));
    window.addEventListener("wp:unauthorized", onUnauthorized);
    return () => window.removeEventListener("wp:unauthorized", onUnauthorized);
  }, []);

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setSession((current) => ({ ready: true, user: null, needsSetup: false }));
    setDrawer(null);
    go("#/");
  }

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  function go(hash) {
    window.location.hash = hash;
  }
  function bump() {
    setRefreshKey((value) => value + 1);
  }
  function notify(message, undo) {
    setToast({ message, undo });
    bump();
  }

  if (!session.ready) {
    return <div className="auth-screen"><p className="lede">Loading the service desk…</p></div>;
  }
  if (!session.user) {
    return <Login needsSetup={session.needsSetup} onSignedIn={(user) => setSession({ ready: true, user, needsSetup: false })} />;
  }

  if (route.page === "print") {
    const back = () => go("#/print");
    if (route.doc === "invoice") return <InvoicePreview id={route.id} back={back} />;
    if (route.doc === "statement") return <StatementPreview id={route.id} back={back} />;
    return <DispatchPreview back={back} />;
  }

  const page = route.page === "customer" ? "customers" : route.page;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Icon name="drop" /></div>
          <div>
            <strong>World Pumps</strong>
            <span>Pool And Filter Service</span>
          </div>
        </div>
        <nav className="nav">
          {NAV.map(([id, label, icon, hash]) => (
            <button key={id} type="button" className={page === id ? "active" : ""} onClick={() => go(hash)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <strong>{meta?.kpis?.totalCustomers ?? "—"}</strong>
          accounts on file
          <div>{meta?.kpis ? `${meta.kpis.poolCustomers} pool · ${meta.kpis.filterCustomers} filter` : ""}</div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <form className="search" onSubmit={(event) => { event.preventDefault(); go(`#/customers?q=${encodeURIComponent(search)}`); }}>
            <Icon name="search" />
            <input aria-label="Search customers" placeholder="Search customers, areas, phones" value={search} onChange={(event) => setSearch(event.target.value)} />
          </form>
          <div className="top-meta">{meta?.today ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${meta.today}T00:00:00Z`)) : ""}</div>
          <button className="btn ghost small" type="button" onClick={() => go("#/account")}>{session.user.name}</button>
          <button className="btn small" type="button" onClick={signOut}>Sign out</button>
          <button className="btn primary" type="button" onClick={() => setDrawer({ type: "service" })}>Log service</button>
        </header>
        <main className="content">
          {route.page === "dashboard" ? (
            <Dashboard
              refreshKey={refreshKey}
              onLog={(prefill) => setDrawer({ type: "service", ...prefill })}
              onBill={(prefill) => setDrawer({ type: "bill", ...prefill })}
              onOpenCustomer={(id) => go(`#/customers/${id}`)}
              onPaid={(bill, options) => notify(
                `Bill ${bill.bill_no} marked paid.`,
                options?.created
                  ? async () => { await api(`/api/bills/${bill.id}`, { method: "DELETE" }); notify("Payment entry removed."); }
                  : async () => { await api(`/api/bills/${bill.id}/unpaid`, { method: "POST" }); notify(`Bill ${bill.bill_no} marked unpaid.`); },
              )}
            />
          ) : null}
          {route.page === "customers" ? (
            <Customers
              meta={meta}
              refreshKey={`${refreshKey}-${route.q}`}
              onOpen={(id) => go(`#/customers/${id}`)}
              onLog={(prefill) => setDrawer({ type: "service", ...prefill })}
              onCreate={() => setDrawer({ type: "customer" })}
              initialQuery={route.q}
            />
          ) : null}
          {route.page === "customer" ? (
            <CustomerDetail
              id={route.id}
              refreshKey={refreshKey}
              onBack={() => go("#/customers")}
              onLog={(prefill) => setDrawer({ type: "service", ...prefill })}
              onEdit={(customer) => setDrawer({ type: "customer", customer })}
              onBill={(prefill) => setDrawer({ type: "bill", ...prefill })}
              onPrint={(id) => go(`#/print/statement/${id}`)}
            />
          ) : null}
          {route.page === "services" ? (
            <Services
              meta={meta}
              refreshKey={refreshKey}
              onLog={(prefill) => setDrawer({ type: "service", ...prefill })}
              onOpenCustomer={(id) => go(`#/customers/${id}`)}
            />
          ) : null}
          {route.page === "bills" ? (
            <Bills
              refreshKey={refreshKey}
              onCreate={() => setDrawer({ type: "bill" })}
              onEdit={(bill) => setDrawer({ type: "bill", billId: bill.id, customerId: bill.customer_id, billNo: bill.bill_no, billDate: bill.bill_date || "", period: bill.period_covered, amount: bill.amount, status: bill.status, notes: bill.notes })}
              onChanged={(message) => notify(message)}
            />
          ) : null}
          {route.page === "import" ? <ImportPage onImported={() => bump()} /> : null}
          {route.page === "print-center" ? <PrintCenter onOpen={go} /> : null}
          {route.page === "account" ? (
            <Account
              user={session.user}
              onUser={(user) => setSession((current) => ({ ...current, user }))}
              onSignOut={signOut}
            />
          ) : null}
        </main>
      </div>
      {drawer?.type === "service" ? (
        <Drawer title={drawer.id ? "Edit service" : "Log service"} lede="The month and year are taken from the service date." onClose={() => setDrawer(null)}>
          <ServiceForm
            initial={drawer}
            onCancel={() => setDrawer(null)}
            onSaved={(result) => {
              setDrawer(null);
              notify(`Saved ${result.customer.progress.label} for ${result.customer.name}.`);
            }}
          />
        </Drawer>
      ) : null}
      {drawer?.type === "bill" ? (
        <Drawer title={drawer.billId ? `Edit bill ${drawer.billNo}` : "Create bill"} lede="Pending reminders stay up until the bill is marked paid." onClose={() => setDrawer(null)}>
          <BillForm
            initial={drawer}
            onCancel={() => setDrawer(null)}
            onSaved={(bill) => {
              setDrawer(null);
              notify(`Bill ${bill.bill_no} saved as ${bill.status}.`);
            }}
          />
        </Drawer>
      ) : null}
      {drawer?.type === "customer" ? (
        <Drawer title={drawer.customer ? "Edit customer" : "Add customer"} lede="Pool plans bill every 8 services. Filter plans follow the cycle on the account." onClose={() => setDrawer(null)}>
          <CustomerForm
            meta={meta}
            initial={drawer.customer}
            onCancel={() => setDrawer(null)}
            onSaved={(customer) => {
              setDrawer(null);
              notify(`${customer.name} saved.`);
              go(`#/customers/${customer.id}`);
            }}
          />
        </Drawer>
      ) : null}
      {toast ? (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          {toast.undo ? <button type="button" onClick={() => { const undo = toast.undo; setToast(null); undo(); }}>Undo</button> : null}
        </div>
      ) : null}
    </div>
  );
}
