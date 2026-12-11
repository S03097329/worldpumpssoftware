import { useEffect, useState } from "react";
import { api } from "./api.js";
import { dayMonth, money, planLabel, reasonText, shortDate } from "./format.js";

function groupReminders(rows) {
  const groups = [];
  for (const row of rows) {
    let group = groups.find((item) => item.key === row.bucket);
    if (!group) {
      group = { key: row.bucket, title: row.bucketTitle, items: [] };
      groups.push(group);
    }
    group.items.push(row);
  }
  return groups;
}

export function Dashboard({ onLog, onBill, onOpenCustomer, onPaid, refreshKey }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let live = true;
    api("/api/dashboard")
      .then((payload) => { if (live) setData(payload); })
      .catch((err) => { if (live) setError(err.message); });
    return () => { live = false; };
  }, [refreshKey]);

  if (error) return <p className="banner">{error}</p>;
  if (!data) return <p className="lede">Loading the service desk…</p>;
  const { kpis } = data;
  const groups = groupReminders(data.serviceReminders);

  async function markPaid(bill) {
    setBusy(bill.id);
    try {
      await api(`/api/bills/${bill.id}/paid`, { method: "POST" });
      onPaid(bill);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function quickPaid(row) {
    setBusy(row.customerId);
    try {
      const bill = await api("/api/bills", {
        method: "POST",
        body: { ...row.draftBill, status: "Paid", billDate: data.today },
      });
      onPaid(bill, { created: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="lede">{data.todayLabel} · pending visits and collections</p>
        </div>
        <button className="btn primary" type="button" onClick={() => onLog()}>Log service</button>
      </header>
      <section className="kpis">
        <article className="kpi" data-testid="kpi-customers">
          <div className="kpi-icon teal" aria-hidden="true">∑</div>
          <div>
            <p className="kpi-label">Total customers</p>
            <p className="kpi-value">{kpis.totalCustomers}</p>
            <p className="kpi-sub">{kpis.poolCustomers} pool · {kpis.filterCustomers} filter</p>
          </div>
        </article>
        <article className="kpi" data-testid="kpi-services">
          <div className="kpi-icon ocean" aria-hidden="true">◷</div>
          <div>
            <p className="kpi-label">Due & upcoming services</p>
            <p className="kpi-value">{kpis.dueServices}</p>
            <p className="kpi-sub">{kpis.overdueServices} overdue · {kpis.dueThisWeek} this week · next 45 days</p>
          </div>
        </article>
        <article className="kpi" data-testid="kpi-payments">
          <div className="kpi-icon rose" aria-hidden="true">₨</div>
          <div>
            <p className="kpi-label">Pending payments</p>
            <p className="kpi-value">{kpis.pendingPaymentAccounts}</p>
            <p className="kpi-sub">{money(kpis.pendingPaymentTotal)} known{kpis.pendingPaymentUnknown ? ` · ${kpis.pendingPaymentUnknown} amounts to confirm` : ""}</p>
          </div>
        </article>
        <article className="kpi" data-testid="kpi-month">
          <div className="kpi-icon amber" aria-hidden="true">✓</div>
          <div>
            <p className="kpi-label">Services this month</p>
            <p className="kpi-value">{kpis.servicesThisMonth}</p>
            <p className="kpi-sub">{data.monthLabel}</p>
          </div>
        </article>
      </section>
      <section className="split">
        <div className="panel" data-testid="service-reminders">
          <div className="panel-head">
            <div>
              <h2>Pending & upcoming services</h2>
              <p>Overdue visits first, then the next 45 days. Pool dates without a booked return are estimated 7 days after the last visit.</p>
            </div>
            <span className="count-pill">{data.serviceReminders.length}</span>
          </div>
          <div className="panel-scroll">
            {groups.map((group) => (
              <div key={group.key}>
                <div className="group-label">{group.title}</div>
                {group.items.map((row) => {
                  const badge = dayMonth(row.nextServiceDate);
                  const tone = row.daysUntil < 0 ? "overdue" : row.daysUntil <= 7 ? "soon" : "";
                  return (
                    <article className="rem-row" key={row.customerId}>
                      <div className={`date-badge ${tone}`}><strong>{badge.day}</strong><span>{badge.month}</span></div>
                      <div>
                        <div className="rem-title">
                          <b>{row.name}</b>
                          <span className={`pill ${tone === "overdue" ? "rose" : tone === "soon" ? "amber" : "teal"}`}>{row.dueLabel}</span>
                        </div>
                        <div className="rem-meta">
                          {row.customerId} · {row.serviceType} · {row.address || row.area} · {row.progressLabel}
                          {row.source === "estimated" ? " · estimated" : ""}
                          {row.cycleStatus === "Bill due" ? " · bill due" : ""}
                        </div>
                      </div>
                      <div className="rem-side">
                        <button className="btn primary small" type="button" onClick={() => onLog({ customerId: row.customerId, serviceDate: data.today })}>Log service</button>
                        <button className="btn ghost small" type="button" onClick={() => onOpenCustomer(row.customerId)}>Open</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className="panel" data-testid="payment-reminders">
          <div className="panel-head">
            <div>
              <h2>Pending payments</h2>
              <p>Unpaid bills, payment-pending flags, and customers who have reached a billing threshold.</p>
            </div>
            <span className="count-pill">{data.paymentReminders.length}</span>
          </div>
          <div className="panel-scroll">
            {data.paymentReminders.map((row) => {
              const bill = row.unpaidBills[0];
              return (
                <article className="rem-row" key={row.customerId}>
                  <div className="date-badge overdue"><strong>{row.serviceType === "Pool" ? "P" : "F"}</strong><span>{row.customerId.replace("FS-", "")}</span></div>
                  <div>
                    <div className="rem-title">
                      <b>{row.name}</b>
                      {reasonText(row.reasons).map((label) => <span className="pill rose" key={label}>{label}</span>)}
                    </div>
                    <div className="rem-meta">
                      {row.customerId} · {planLabel(row.billingPlan)} · {row.address || row.area}
                      {bill ? ` · Bill ${bill.bill_no}` : ""}
                      {row.notes ? ` · ${row.notes}` : ""}
                    </div>
                  </div>
                  <div className="rem-side">
                    <div className="rem-amt">
                      <strong>{row.amountKnown ? money(row.amount) : "Amount not on file"}</strong>
                      <span>{row.progressLabel}</span>
                    </div>
                    <div className="row-actions">
                      {bill ? (
                        <button className="btn small" type="button" disabled={busy === bill.id} onClick={() => markPaid(bill)}>Mark paid</button>
                      ) : row.draftBill.amount != null ? (
                        <button className="btn small" type="button" disabled={busy === row.customerId} onClick={() => quickPaid(row)}>Mark paid</button>
                      ) : (
                        <button className="btn small" type="button" onClick={() => onBill({ ...row.draftBill, status: "Paid" })}>Mark paid</button>
                      )}
                      <button className="btn primary small" type="button" onClick={() => onBill(row.draftBill)}>Create bill</button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
      <p className="fine">Figures are for {shortDate(data.today)}. Known pending total adds unpaid bills, completed cycles at the account rate, and balances written on the customer card.</p>
    </div>
  );
}
