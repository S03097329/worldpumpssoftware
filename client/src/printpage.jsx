import { useEffect, useState } from "react";
import { api } from "./api.js";
import { COMPANY_NAME, longDate, money, shortDate } from "./format.js";

function Toolbar({ title, back }) {
  return (
    <div className="print-toolbar no-print">
      <button className="btn" type="button" onClick={back}>Back</button>
      <strong>{title}</strong>
      <button className="btn primary" type="button" onClick={() => window.print()}>Print</button>
    </div>
  );
}

function Letterhead({ kind, stamp }) {
  return (
    <header className="letterhead">
      <div>
        <h1>{COMPANY_NAME}</h1>
        <p>Pool maintenance · Water filters & softeners</p>
        <p>Lahore, Pakistan</p>
      </div>
      <div>
        <div className="doc-kind">{kind}</div>
        {stamp ? <div className={`stamp ${stamp === "PAID" ? "paid" : ""}`}>{stamp}</div> : null}
      </div>
    </header>
  );
}

export function PrintCenter({ onOpen }) {
  const [bills, setBills] = useState([]);
  const [customers, setCustomers] = useState([]);
  useEffect(() => {
    api("/api/bills").then((data) => setBills(data.bills));
    api("/api/customers").then((data) => setCustomers(data.customers));
  }, []);
  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Print center</h1>
          <p className="lede">Print-ready invoice, service history, and the daily dispatch and collection list.</p>
        </div>
      </header>
      <div className="stat-row">
        <article className="stat">
          <h2>Customer bill</h2>
          <p className="lede">Bill number, date, customer, services covered, amount in PKR, and payment status.</p>
          <select aria-label="Choose a bill to print" defaultValue="" onChange={(event) => event.target.value && onOpen(`#/print/invoice/${event.target.value}`)} style={{ marginTop: 10 }}>
            <option value="">Choose a bill</option>
            {bills.map((bill) => <option key={bill.id} value={bill.id}>{bill.bill_no} · {bill.customer_name} · {bill.status}</option>)}
          </select>
        </article>
        <article className="stat">
          <h2>Service history</h2>
          <p className="lede">Every logged visit for one customer, grouped by month.</p>
          <select aria-label="Choose a customer statement" defaultValue="" onChange={(event) => event.target.value && onOpen(`#/print/statement/${event.target.value}`)} style={{ marginTop: 10 }}>
            <option value="">Choose a customer</option>
            {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.id} · {customer.name}</option>)}
          </select>
        </article>
        <article className="stat">
          <h2>Dispatch & collection</h2>
          <p className="lede">Pending services and pending payments for the day.</p>
          <button className="btn primary" style={{ marginTop: 10 }} type="button" onClick={() => onOpen("#/print/dispatch")}>Open list</button>
        </article>
      </div>
    </div>
  );
}

export function InvoicePreview({ id, back }) {
  const [bill, setBill] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/api/bills/${id}`).then(setBill).catch((err) => setError(err.message));
  }, [id]);
  if (error) return <div className="sheet-page"><p className="banner">{error}</p></div>;
  if (!bill) return <div className="sheet-page"><p className="lede">Preparing invoice…</p></div>;
  const description = bill.service_type === "Pool"
    ? `Pool maintenance services (${bill.period_covered || "as agreed"})`
    : `Filter / softener service (${bill.period_covered || "as agreed"})`;
  return (
    <div className="sheet-page">
      <Toolbar title={`Print preview · Invoice ${bill.bill_no}`} back={back} />
      <article className="paper" data-testid="invoice-sheet">
        <Letterhead kind="INVOICE" stamp={bill.status === "Paid" ? "PAID" : "UNPAID"} />
        <div className="bill-meta">
          <div>
            <h3>Bill to</h3>
            <strong>{bill.customer_name}</strong>
            <p>{bill.customer_code} · {bill.service_type}</p>
            <p>{bill.customer_address || "Address not on file"}</p>
            <p>{bill.customer_phone || ""}</p>
          </div>
          <div>
            <h3>Bill</h3>
            <p><b>No.</b> {bill.bill_no}</p>
            <p><b>Date.</b> {bill.bill_date ? longDate(bill.bill_date) : "Not recorded"}</p>
            <p><b>Status.</b> {bill.status}</p>
          </div>
        </div>
        <table className="invoice-table">
          <thead><tr><th>Description</th><th>Services / period covered</th><th>Amount</th></tr></thead>
          <tbody>
            <tr>
              <td>{description}</td>
              <td>{bill.period_covered || "—"}</td>
              <td>{money(bill.amount)}</td>
            </tr>
          </tbody>
        </table>
        <div className="total-row">
          <div className="total-box">
            <span>Amount due</span>
            <strong>{money(bill.amount)}</strong>
            <span>{bill.status === "Paid" ? "Received" : "Unpaid"}</span>
          </div>
        </div>
        <p className="fine">Please quote bill {bill.bill_no} when you settle this invoice with {COMPANY_NAME}. Thank you for trusting us with your pool and filter care.</p>
        <div className="sign"><div>Customer</div><div>For World Pumps</div></div>
      </article>
    </div>
  );
}

export function StatementPreview({ id, back }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/api/customers/${encodeURIComponent(id)}`).then(setData).catch((err) => setError(err.message));
  }, [id]);
  if (error) return <div className="sheet-page"><p className="banner">{error}</p></div>;
  if (!data) return <div className="sheet-page"><p className="lede">Preparing statement…</p></div>;
  const customer = data.customer;
  return (
    <div className="sheet-page">
      <Toolbar title={`Print preview · Service history ${customer.id}`} back={back} />
      <article className="paper" data-testid="statement-sheet">
        <Letterhead kind="SERVICE HISTORY" />
        <div className="bill-meta">
          <div>
            <h3>Customer</h3>
            <strong>{customer.name}</strong>
            <p>{customer.id} · {customer.service_type} · {customer.billing_plan}</p>
            <p>{customer.address}</p>
            <p>{customer.phone}</p>
          </div>
          <div>
            <h3>Cycle</h3>
            <p>{customer.progress.label}</p>
            <p>Total services {customer.total_services}</p>
            <p>Next visit {shortDate(customer.next_service_date)}</p>
          </div>
        </div>
        {customer.opening_count > 0 ? <p className="note">{customer.opening_count} services were on record before this tracker and are not listed as individual visits.</p> : null}
        {data.logsByMonth.map((group) => (
          <section key={group.month}>
            <h3 style={{ marginTop: 16 }}>{group.month}</h3>
            <table className="invoice-table">
              <thead><tr><th>Date</th><th>Work done</th><th>Technician</th><th>Parts</th></tr></thead>
              <tbody>
                {group.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{longDate(entry.service_date)}</td>
                    <td>{entry.work_done}</td>
                    <td>{entry.technician || "—"}</td>
                    <td>{entry.parts_used || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        {!data.logs.length ? <p className="fine">No visits logged yet.</p> : null}
      </article>
    </div>
  );
}

export function DispatchPreview({ back }) {
  const [data, setData] = useState(null);
  useEffect(() => { api("/api/dashboard").then(setData); }, []);
  if (!data) return <div className="sheet-page"><p className="lede">Preparing dispatch list…</p></div>;
  return (
    <div className="sheet-page">
      <Toolbar title="Print preview · Dispatch and collection" back={back} />
      <article className="paper" data-testid="dispatch-sheet">
        <Letterhead kind="DISPATCH" />
        <p style={{ marginTop: 12 }}><b>{data.todayLabel}</b> · visits to run and balances to collect.</p>
        <h3 style={{ marginTop: 18 }}>Pending services ({data.serviceReminders.length})</h3>
        <table className="invoice-table">
          <thead><tr><th>When</th><th>Customer</th><th>Area</th><th>Cycle</th><th>Phone</th></tr></thead>
          <tbody>
            {data.serviceReminders.map((row) => (
              <tr key={row.customerId}>
                <td>{shortDate(row.nextServiceDate)} · {row.dueLabel}</td>
                <td>{row.name}<div className="muted">{row.customerId} · {row.serviceType}</div></td>
                <td>{row.address}</td>
                <td>{row.progressLabel}</td>
                <td>{row.phone || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 style={{ marginTop: 18 }}>Pending payments ({data.paymentReminders.length})</h3>
        <table className="invoice-table">
          <thead><tr><th>Customer</th><th>Reason</th><th>Amount</th><th>Collected</th></tr></thead>
          <tbody>
            {data.paymentReminders.map((row) => (
              <tr key={row.customerId}>
                <td>{row.name}<div className="muted">{row.customerId} · {row.address}</div></td>
                <td>{row.reasons.join(", ")}{row.unpaidBills[0] ? ` · ${row.unpaidBills[0].bill_no}` : ""}</td>
                <td>{row.amountKnown ? money(row.amount) : "Confirm"}</td>
                <td>□</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="sign"><div>Technician</div><div>Collected by</div></div>
      </article>
    </div>
  );
}

