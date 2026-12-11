import { useEffect, useState } from "react";
import { api } from "./api.js";
import { longDate, money, planLabel, shortDate } from "./format.js";

const EMPTY = { q: "", serviceType: "", plan: "", area: "", status: "", payment: "" };

function paymentClass(state) {
  if (state === "Unpaid" || state === "Payment pending" || state === "Bill due") return "rose";
  if (state === "Clear") return "good";
  return "";
}

export function Customers({ meta, onOpen, onLog, onCreate, refreshKey, initialQuery = "" }) {
  const [filters, setFilters] = useState({ ...EMPTY, q: initialQuery });
  const [customers, setCustomers] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setFilters((current) => current.q === initialQuery ? current : { ...current, q: initialQuery });
  }, [initialQuery]);

  useEffect(() => {
    const handle = setTimeout(() => {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
      api(`/api/customers?${params.toString()}`)
        .then((data) => { setCustomers(data.customers); setLoaded(true); })
        .catch((err) => { setError(err.message); setLoaded(true); });
    }, 180);
    return () => clearTimeout(handle);
  }, [filters, refreshKey]);

  function set(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Customers</h1>
          <p className="lede">Pool and filter accounts, billing progress, and payment flags.</p>
        </div>
        <button className="btn primary" type="button" onClick={onCreate}>Add customer</button>
      </header>
      <div className="chips">
        <button className={`chip ${filters.payment === "" && !filters.serviceType ? "active" : ""}`} type="button" onClick={() => setFilters(EMPTY)}>All accounts</button>
        <button className={`chip ${filters.serviceType === "Pool" ? "active" : ""}`} type="button" onClick={() => set("serviceType", filters.serviceType === "Pool" ? "" : "Pool")}>Pool</button>
        <button className={`chip ${filters.serviceType === "Filter" ? "active" : ""}`} type="button" onClick={() => set("serviceType", filters.serviceType === "Filter" ? "" : "Filter")}>Filter</button>
        <button className={`chip ${filters.payment === "unpaid" ? "active" : ""}`} type="button" onClick={() => set("payment", filters.payment === "unpaid" ? "" : "unpaid")}>Unpaid bills</button>
        <button className={`chip ${filters.payment === "flag" ? "active" : ""}`} type="button" onClick={() => set("payment", filters.payment === "flag" ? "" : "flag")}>Payment pending</button>
        <button className={`chip ${filters.payment === "cycle" ? "active" : ""}`} type="button" onClick={() => set("payment", filters.payment === "cycle" ? "" : "cycle")}>Cycle due</button>
      </div>
      <div className="filters">
        <input type="search" placeholder="Search name, ID, phone, area" value={filters.q} onChange={(event) => set("q", event.target.value)} aria-label="Search customers" />
        <select aria-label="Service type" value={filters.serviceType} onChange={(event) => set("serviceType", event.target.value)}>
          <option value="">All services</option>
          <option>Pool</option>
          <option>Filter</option>
        </select>
        <select aria-label="Billing plan" value={filters.plan} onChange={(event) => set("plan", event.target.value)}>
          <option value="">All plans</option>
          {(meta?.plans || []).map((plan) => <option key={plan} value={plan}>{planLabel(plan)}</option>)}
        </select>
        <select aria-label="Area" value={filters.area} onChange={(event) => set("area", event.target.value)}>
          <option value="">All areas</option>
          {(meta?.areas || []).map((area) => <option key={area}>{area}</option>)}
        </select>
        <select aria-label="Status" value={filters.status} onChange={(event) => set("status", event.target.value)}>
          <option value="">All statuses</option>
          {(meta?.statuses || ["Active"]).map((status) => <option key={status}>{status}</option>)}
        </select>
        <select aria-label="Payment" value={filters.payment} onChange={(event) => set("payment", event.target.value)}>
          <option value="">Any payment</option>
          <option value="attention">Needs attention</option>
          <option value="pending">Pending</option>
          <option value="flag">Payment flag</option>
          <option value="unpaid">Unpaid bill</option>
          <option value="cycle">Cycle due</option>
          <option value="clear">Clear</option>
        </select>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Type</th>
              <th>Plan</th>
              <th>Cycle</th>
              <th>Next service</th>
              <th>Payment</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => {
              const progress = customer.progress;
              const width = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;
              return (
                <tr className="click" key={customer.id} onClick={() => onOpen(customer.id)}>
                  <td>
                    <div className="who">
                      <b>{customer.name}</b>
                      <span>{customer.id} · {customer.address || customer.area_group}{customer.phone ? ` · ${customer.phone}` : ""}</span>
                    </div>
                  </td>
                  <td><span className={`pill ${customer.service_type === "Pool" ? "ocean" : "teal"}`}>{customer.service_type}</span></td>
                  <td>{planLabel(customer.billing_plan)}</td>
                  <td>
                    <div className="cycle-top">
                      <b>{progress.total ? `${progress.current}/${progress.total}` : progress.label}</b>
                      <span>{progress.status}</span>
                    </div>
                    {progress.total ? <div className={`bar ${progress.complete ? "full" : ""}`}><span style={{ width: `${width}%` }} /></div> : null}
                  </td>
                  <td>
                    <div className="who">
                      <b>{shortDate(customer.next_service_date)}</b>
                      <span>{customer.next_service_source === "estimated" ? "Estimated" : customer.next_bill_date ? `Bill ${shortDate(customer.next_bill_date)}` : "—"}</span>
                    </div>
                  </td>
                  <td>
                    <span className={`pill ${paymentClass(customer.payment_state)}`}>{customer.payment_state}</span>
                    {customer.unpaid_total > 0 ? <div className="muted">{money(customer.unpaid_total)}</div> : null}
                  </td>
                  <td>
                    <button className="btn small" type="button" onClick={(event) => { event.stopPropagation(); onLog({ customerId: customer.id }); }}>Log</button>
                  </td>
                </tr>
              );
            })}
            {!loaded ? <tr><td colSpan="7"><div className="empty">Loading customers…</div></td></tr> : null}
            {loaded && !customers.length ? <tr><td colSpan="7"><div className="empty">No customers match these filters.</div></td></tr> : null}
          </tbody>
        </table>
      </div>
      <p className="fine">{customers.length} shown. Progress counts services toward the next bill. A full bar means the cycle is complete and waiting to be invoiced.</p>
    </div>
  );
}

export function CustomerDetail({ id, onBack, onLog, onEdit, onBill, onPrint, refreshKey }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api(`/api/customers/${encodeURIComponent(id)}`).then(setData).catch((err) => setError(err.message));
  }, [id, refreshKey]);
  if (error) return <p className="banner">{error}</p>;
  if (!data) return <p className="lede">Loading customer…</p>;
  const customer = data.customer;
  const progress = customer.progress;
  const width = progress.total ? Math.round((progress.current / progress.total) * 100) : 0;
  return (
    <div>
      <header className="page-head">
        <div>
          <button className="btn ghost small" type="button" onClick={onBack}>Back to customers</button>
          <h1 style={{ marginTop: 8 }}>{customer.name}</h1>
          <p className="lede">{customer.id} · {customer.address || "No address"}{customer.phone ? ` · ${customer.phone}` : ""}</p>
        </div>
        <div className="actions">
          <button className="btn" type="button" onClick={() => onEdit(customer)}>Edit</button>
          <button className="btn" type="button" onClick={() => onPrint(customer.id)}>Service history</button>
          <button className="btn" type="button" onClick={() => onBill({ customerId: customer.id, coverCycle: customer.unbilled_cycles > 0, clearFlag: Boolean(customer.payment_pending) })}>Create bill</button>
          <button className="btn primary" type="button" onClick={() => onLog({ customerId: customer.id })}>Log service</button>
        </div>
      </header>
      <div className="actions" style={{ marginBottom: 12 }}>
        <span className={`pill ${customer.service_type === "Pool" ? "ocean" : "teal"}`}>{customer.service_type}</span>
        <span className="pill">{planLabel(customer.billing_plan)}</span>
        <span className={`pill ${paymentClass(customer.payment_state)}`}>{customer.payment_state}</span>
        <span className="pill">{customer.status}</span>
        {customer.equipment_model ? <span className="pill">{customer.equipment_model}</span> : null}
      </div>
      <section className="stat-row">
        <article className="stat">
          <p className="kpi-label">Billing cycle</p>
          <p className="big">{progress.label}</p>
          {progress.total ? <div className={`bar ${progress.complete ? "full" : ""}`} style={{ width: "100%", marginTop: 10 }}><span style={{ width: `${width}%` }} /></div> : null}
          <p className="kpi-sub">{progress.cyclesDue ? `${progress.cyclesDue} completed cycle${progress.cyclesDue === 1 ? "" : "s"} waiting for a bill` : progress.status}</p>
        </article>
        <article className="stat">
          <p className="kpi-label">Next pending service</p>
          <p className="big">{shortDate(customer.next_service_date)}</p>
          <p className="kpi-sub">{customer.next_service_source === "estimated" ? "Estimated from the last visit" : "Scheduled"} · last visit {shortDate(customer.last_visit_date)}</p>
        </article>
        <article className="stat">
          <p className="kpi-label">Payments</p>
          <p className="big">{customer.unpaid_total ? money(customer.unpaid_total) : customer.payment_state}</p>
          <p className="kpi-sub">{customer.rate ? `${money(customer.rate)} rate` : "Rate not set"} · {customer.total_services} services on record</p>
        </article>
      </section>
      {customer.opening_count > 0 ? <p className="note" style={{ marginBottom: 12 }}>{customer.opening_count} services were on record before this tracker and are included in the total of {customer.total_services}. The visit list below is the history logged here.</p> : null}
      {customer.notes ? <p className="note" style={{ marginBottom: 12 }}>{customer.notes}</p> : null}
      <div className="detail-grid">
        <section className="panel">
          <div className="panel-head"><h2>Service history</h2><span className="muted">{data.logs.length} logged</span></div>
          <div style={{ padding: "0 14px 14px" }}>
            {data.logsByMonth.map((group) => (
              <div key={group.month} className="month-block">
                <div className="month-head"><h3>{group.month}</h3><span className="muted">{group.entries.length}</span></div>
                {group.entries.map((entry) => (
                  <article className="rem-row" key={entry.id}>
                    <div className="date-badge"><strong>{Number(entry.service_date.slice(8, 10))}</strong><span>{entry.service_date.slice(5, 7)}</span></div>
                    <div>
                      <b>{entry.work_done}</b>
                      <div className="rem-meta">{longDate(entry.service_date)} · {entry.technician || "Technician not recorded"}{entry.parts_used ? ` · Parts: ${entry.parts_used}` : ""}{entry.notes && entry.notes !== entry.work_done ? ` · ${entry.notes}` : ""}</div>
                    </div>
                  </article>
                ))}
              </div>
            ))}
            {!data.logs.length ? <div className="empty">No visits logged yet.</div> : null}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head"><h2>Bills</h2></div>
          <div style={{ padding: "0 14px 14px" }}>
            {data.bills.map((bill) => (
              <article className="rem-row" key={bill.id}>
                <div>
                  <div className="rem-title"><b>Bill {bill.bill_no}</b><span className={`pill ${bill.status === "Paid" ? "good" : "rose"}`}>{bill.status}</span></div>
                  <div className="rem-meta">{shortDate(bill.bill_date)} · {bill.period_covered || "No period recorded"}</div>
                </div>
                <div className="rem-amt"><strong>{money(bill.amount)}</strong></div>
              </article>
            ))}
            {!data.bills.length ? <div className="empty">No bills yet.</div> : null}
          </div>
        </section>
      </div>
    </div>
  );
}
