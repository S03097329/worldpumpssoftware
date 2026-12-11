import { useEffect, useMemo, useState } from "react";
import { api } from "./api.js";
import { shortDate } from "./format.js";

export function Services({ meta, onLog, onOpenCustomer, refreshKey }) {
  const [filters, setFilters] = useState({ q: "", serviceType: "", technician: "", year: "", month: "", customerId: "" });
  const [services, setServices] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    api(`/api/services?${params.toString()}`).then((data) => setServices(data.services)).catch((err) => setError(err.message));
  }, [filters, refreshKey]);

  const groups = useMemo(() => {
    const list = [];
    for (const row of services) {
      let group = list.find((item) => item.month === row.month_label);
      if (!group) {
        group = { month: row.month_label, rows: [] };
        list.push(group);
      }
      group.rows.push(row);
    }
    return list;
  }, [services]);

  function set(key, value) {
    setFilters((current) => ({ ...current, [key]: value }));
  }

  async function remove(row) {
    if (!window.confirm(`Delete the ${row.service_date} visit for ${row.customer_name}? The billing cycle will be recalculated.`)) return;
    await api(`/api/services/${row.id}`, { method: "DELETE" });
    setFilters((current) => ({ ...current }));
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Service log</h1>
          <p className="lede">Every visit with its date and calendar month. Logging a visit updates the customer’s cycle and the next reminder.</p>
        </div>
        <button className="btn primary" type="button" data-testid="open-log-form" onClick={() => onLog()}>Log service</button>
      </header>
      <div className="filters">
        <input type="search" placeholder="Search customer, work, technician" aria-label="Search service log" value={filters.q} onChange={(event) => set("q", event.target.value)} />
        <select aria-label="Month" value={filters.month} onChange={(event) => set("month", event.target.value)}>
          <option value="">All months</option>
          {(meta?.months || []).map((month) => <option key={month.month_label} value={month.month}>{month.month_label}</option>)}
        </select>
        <select aria-label="Year" value={filters.year} onChange={(event) => set("year", event.target.value)}>
          <option value="">All years</option>
          {[...new Set((meta?.months || []).map((month) => month.year))].map((year) => <option key={year}>{year}</option>)}
        </select>
        <select aria-label="Service type" value={filters.serviceType} onChange={(event) => set("serviceType", event.target.value)}>
          <option value="">All services</option>
          <option>Pool</option>
          <option>Filter</option>
        </select>
        <select aria-label="Technician" value={filters.technician} onChange={(event) => set("technician", event.target.value)}>
          <option value="">All technicians</option>
          {(meta?.technicians || []).map((name) => <option key={name}>{name}</option>)}
        </select>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {groups.map((group) => (
        <section key={group.month} className="month-block">
          <div className="month-head">
            <h3>{group.month}</h3>
            <span className="muted">{group.rows.length} visit{group.rows.length === 1 ? "" : "s"}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Month</th>
                  <th>Customer</th>
                  <th>Type</th>
                  <th>Technician</th>
                  <th>Work done</th>
                  <th>Next service</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{shortDate(row.service_date)}</td>
                    <td>{row.month_label}</td>
                    <td><button className="btn ghost small" type="button" onClick={() => onOpenCustomer(row.customer_id)}>{row.customer_name}</button></td>
                    <td><span className={`pill ${row.service_type === "Pool" ? "ocean" : "teal"}`}>{row.service_type}</span></td>
                    <td>{row.technician || "—"}</td>
                    <td>{row.work_done}{row.parts_used ? <div className="muted">Parts: {row.parts_used}</div> : null}</td>
                    <td>{shortDate(row.next_service_date)}</td>
                    <td><button className="btn ghost small" type="button" onClick={() => remove(row)}>Delete</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
      {!groups.length ? <div className="panel empty">No service logs match these filters.</div> : null}
    </div>
  );
}
