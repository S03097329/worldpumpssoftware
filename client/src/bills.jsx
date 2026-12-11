import { useEffect, useState } from "react";
import { api } from "./api.js";
import { money, shortDate } from "./format.js";

export function Bills({ onCreate, onEdit, onChanged, refreshKey }) {
  const [filters, setFilters] = useState({ q: "", status: "" });
  const [bills, setBills] = useState([]);
  const [error, setError] = useState("");

  function load() {
    const params = new URLSearchParams();
    if (filters.q) params.set("q", filters.q);
    if (filters.status) params.set("status", filters.status);
    api(`/api/bills?${params.toString()}`).then((data) => setBills(data.bills)).catch((err) => setError(err.message));
  }

  useEffect(() => { load(); }, [filters, refreshKey]);

  async function mark(bill, paid) {
    await api(`/api/bills/${bill.id}/${paid ? "paid" : "unpaid"}`, { method: "POST" });
    onChanged(paid ? `Bill ${bill.bill_no} marked paid.` : `Bill ${bill.bill_no} marked unpaid.`);
  }

  async function remove(bill) {
    if (!window.confirm(`Delete bill ${bill.bill_no}?`)) return;
    await api(`/api/bills/${bill.id}`, { method: "DELETE" });
    onChanged(`Bill ${bill.bill_no} deleted.`);
  }

  const outstanding = bills.filter((bill) => bill.status === "Unpaid").reduce((sum, bill) => sum + bill.amount, 0);

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Bills</h1>
          <p className="lede">Invoices stay on the pending list until they are marked paid. {filters.status !== "Paid" ? `${money(outstanding)} unpaid in this view.` : ""}</p>
        </div>
        <button className="btn primary" type="button" onClick={() => onCreate()}>Create bill</button>
      </header>
      <div className="filters">
        <input type="search" placeholder="Search bill no or customer" aria-label="Search bills" value={filters.q} onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))} />
        <select aria-label="Bill status" value={filters.status} onChange={(event) => setFilters((current) => ({ ...current, status: event.target.value }))}>
          <option value="">All statuses</option>
          <option>Unpaid</option>
          <option>Paid</option>
        </select>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Bill no</th>
              <th>Date</th>
              <th>Customer</th>
              <th>Services / period</th>
              <th>Amount</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {bills.map((bill) => (
              <tr key={bill.id}>
                <td><b>{bill.bill_no}</b></td>
                <td>{shortDate(bill.bill_date)}</td>
                <td><div className="who"><b>{bill.customer_name}</b><span>{bill.customer_id} · {bill.address || bill.customer_address}</span></div></td>
                <td>{bill.period_covered || "—"}</td>
                <td>{money(bill.amount)}</td>
                <td><span className={`pill ${bill.status === "Paid" ? "good" : "rose"}`}>{bill.status}</span></td>
                <td className="row-actions">
                  {bill.status === "Unpaid"
                    ? <button className="btn small" type="button" onClick={() => mark(bill, true)}>Mark paid</button>
                    : <button className="btn small" type="button" onClick={() => mark(bill, false)}>Mark unpaid</button>}
                  <a className="btn small" href={`#/print/invoice/${bill.id}`} data-print-bill={bill.bill_no}>Print</a>
                  <button className="btn ghost small" type="button" onClick={() => onEdit(bill)}>Edit</button>
                  <button className="btn ghost small" type="button" onClick={() => remove(bill)}>Delete</button>
                </td>
              </tr>
            ))}
            {!bills.length ? <tr><td colSpan="7"><div className="empty">No bills match.</div></td></tr> : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
