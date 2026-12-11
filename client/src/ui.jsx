import { useEffect, useState } from "react";
import { api } from "./api.js";
import { longDate, monthLabel, planLabel, suggestNext } from "./format.js";

export function Icon({ name }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round" };
  if (name === "drop") {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="currentColor" d="M12 2.5c2.8 3.8 6.2 7.4 6.2 11.1a6.2 6.2 0 1 1-12.4 0C5.8 9.9 9.2 6.3 12 2.5z" />
      </svg>
    );
  }
  const paths = {
    home: "M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z",
    people: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M17 11a3 3 0 1 0-3-3M9.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a3.5 3.5 0 0 0-2.5-3.3",
    clipboard: "M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1zM8 6H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2",
    bill: "M6 3h12v18l-2-1.2L14 21l-2-1.2L10 21l-2-1.2L6 21zM9 8h6M9 12h6",
    import: "M12 3v12m0 0 4-4m-4 4-4-4M5 21h14",
    print: "M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v7H6z",
    search: "M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.3-4.3",
    user: "M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zM4 20a8 8 0 0 1 16 0",
  };
  return (
    <svg {...common} aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

export function Drawer({ title, lede, onClose, children }) {
  return (
    <div className="drawer-back" onMouseDown={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()}>
        <div className="page-head">
          <div>
            <h2>{title}</h2>
            {lede ? <p className="lede">{lede}</p> : null}
          </div>
          <button className="btn ghost small" type="button" onClick={onClose}>Close</button>
        </div>
        {children}
      </aside>
    </div>
  );
}

function useCustomers() {
  const [customers, setCustomers] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api("/api/customers").then((data) => setCustomers(data.customers)).catch((err) => setError(err.message));
  }, []);
  return { customers, error };
}

export function ServiceForm({ initial = {}, onSaved, onCancel }) {
  const { customers, error: loadError } = useCustomers();
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    customerId: initial.customerId || "",
    serviceDate: initial.serviceDate || today,
    technician: initial.technician || "",
    workDone: initial.workDone || "",
    partsUsed: initial.partsUsed || "",
    notes: initial.notes || "",
    nextServiceDate: initial.nextServiceDate || "",
    serviceType: initial.serviceType || "",
  });
  const [nextTouched, setNextTouched] = useState(Boolean(initial.nextServiceDate));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const customer = customers.find((item) => item.id === form.customerId);
  const [technicians, setTechnicians] = useState([]);
  useEffect(() => {
    api("/api/meta").then((meta) => setTechnicians(meta.technicians || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (!customer) return;
    setForm((current) => ({ ...current, serviceType: customer.service_type }));
  }, [customer?.id]);

  useEffect(() => {
    if (nextTouched || !customer || !form.serviceDate) return;
    setForm((current) => ({ ...current, nextServiceDate: suggestNext(customer, form.serviceDate) }));
  }, [customer?.id, form.serviceDate, nextTouched]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        customerId: form.customerId,
        serviceDate: form.serviceDate,
        serviceType: form.serviceType || customer?.service_type,
        technician: form.technician,
        workDone: form.workDone,
        partsUsed: form.partsUsed,
        notes: form.notes,
        nextServiceDate: form.nextServiceDate || null,
      };
      const result = initial.id
        ? await api(`/api/services/${initial.id}`, { method: "PUT", body: payload })
        : await api("/api/services", { method: "POST", body: payload });
      onSaved(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" data-testid="service-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="svc-customer">Customer</label>
        <select id="svc-customer" required value={form.customerId} onChange={(event) => set("customerId", event.target.value)}>
          <option value="">Select a customer</option>
          {customers.map((item) => (
            <option key={item.id} value={item.id}>{item.id} — {item.name}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="svc-date">Service date</label>
        <input id="svc-date" type="date" required value={form.serviceDate} onChange={(event) => set("serviceDate", event.target.value)} />
      </div>
      <div className="derived" data-testid="derived-month">Month & year: {form.serviceDate ? monthLabel(form.serviceDate) : "—"}</div>
      <div className="field">
        <label htmlFor="svc-type">Service type</label>
        <input id="svc-type" value={form.serviceType || "—"} readOnly />
      </div>
      <div className="field">
        <label htmlFor="svc-tech">Technician / worker name</label>
        <input id="svc-tech" list="tech-list" value={form.technician} onChange={(event) => set("technician", event.target.value)} placeholder="Who did the work" />
        <datalist id="tech-list">{[...technicians].map((name) => <option key={name} value={name} />)}</datalist>
      </div>
      <div className="field">
        <label htmlFor="svc-work">Work done</label>
        <textarea id="svc-work" required rows="3" value={form.workDone} onChange={(event) => set("workDone", event.target.value)} placeholder="What was completed" />
      </div>
      <div className="field">
        <label htmlFor="svc-parts">Parts used</label>
        <input id="svc-parts" value={form.partsUsed} onChange={(event) => set("partsUsed", event.target.value)} placeholder="Optional" />
      </div>
      <div className="field">
        <label htmlFor="svc-notes">Notes</label>
        <textarea id="svc-notes" rows="2" value={form.notes} onChange={(event) => set("notes", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="svc-next">Next scheduled service date</label>
        <input id="svc-next" type="date" value={form.nextServiceDate || ""} onChange={(event) => { setNextTouched(true); set("nextServiceDate", event.target.value); }} />
        <span className="muted">{customer?.service_type === "Pool" ? "Suggested 7 days after this visit." : "Suggested from the billing plan. Clear it if this account is on call."}</span>
      </div>
      {loadError || error ? <p className="form-error">{loadError || error}</p> : null}
      <div className="actions">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? "Saving…" : initial.id ? "Update service" : "Save service"}</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function BillForm({ initial = {}, onSaved, onCancel }) {
  const { customers } = useCustomers();
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    customerId: initial.customerId || "",
    billNo: initial.billNo || "",
    billDate: initial.billDate || today,
    periodCovered: initial.period || initial.periodCovered || "",
    amount: initial.amount ?? "",
    status: initial.status || "Unpaid",
    coverCycle: Boolean(initial.coverCycle),
    clearFlag: initial.clearFlag !== false,
    notes: initial.notes || "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const customer = customers.find((item) => item.id === form.customerId);

  useEffect(() => {
    if (!customer) return;
    setForm((current) => ({
      ...current,
      amount: current.amount === "" && customer.rate ? customer.rate : current.amount,
      coverCycle: current.coverCycle || customer.unbilled_cycles > 0,
      clearFlag: customer.payment_pending ? current.clearFlag : false,
    }));
  }, [customer?.id]);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = {
        customerId: form.customerId,
        billNo: form.billNo || undefined,
        billDate: form.billDate,
        periodCovered: form.periodCovered,
        amount: form.amount,
        status: form.status,
        coverCycle: form.coverCycle,
        clearFlag: form.clearFlag,
        notes: form.notes,
      };
      const result = initial.billId
        ? await api(`/api/bills/${initial.billId}`, { method: "PUT", body: payload })
        : await api("/api/bills", { method: "POST", body: payload });
      onSaved(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" data-testid="bill-form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="bill-customer">Customer</label>
        <select id="bill-customer" required value={form.customerId} onChange={(event) => set("customerId", event.target.value)} disabled={Boolean(initial.billId)}>
          <option value="">Select a customer</option>
          {customers.map((item) => <option key={item.id} value={item.id}>{item.id} — {item.name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="bill-no">Bill no</label>
        <input id="bill-no" value={form.billNo} onChange={(event) => set("billNo", event.target.value)} placeholder="Leave blank for the next number" />
      </div>
      <div className="field">
        <label htmlFor="bill-date">Date</label>
        <input id="bill-date" type="date" value={form.billDate || ""} onChange={(event) => set("billDate", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="bill-period">Services / period covered</label>
        <input id="bill-period" value={form.periodCovered} onChange={(event) => set("periodCovered", event.target.value)} placeholder="1-8 or December 2026" />
      </div>
      <div className="field">
        <label htmlFor="bill-amount">Amount (PKR)</label>
        <input id="bill-amount" required inputMode="decimal" value={form.amount} onChange={(event) => set("amount", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="bill-status">Status</label>
        <select id="bill-status" value={form.status} onChange={(event) => set("status", event.target.value)}>
          <option>Unpaid</option>
          <option>Paid</option>
        </select>
      </div>
      {!initial.billId && customer?.unbilled_cycles > 0 ? (
        <label className="check"><input type="checkbox" checked={form.coverCycle} onChange={(event) => set("coverCycle", event.target.checked)} /> This bill covers one completed billing cycle ({customer.progress.label})</label>
      ) : null}
      {!initial.billId && customer?.payment_pending ? (
        <label className="check"><input type="checkbox" checked={form.clearFlag} onChange={(event) => set("clearFlag", event.target.checked)} /> Clear the payment-pending flag once this bill is recorded</label>
      ) : null}
      <div className="field">
        <label htmlFor="bill-notes">Notes</label>
        <textarea id="bill-notes" rows="2" value={form.notes} onChange={(event) => set("notes", event.target.value)} />
      </div>
      {customer ? <p className="muted">On file: {customer.progress.label}{customer.rate ? ` · rate ${customer.rate}` : ""}</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
      <div className="actions">
        <button className="btn primary" disabled={busy} type="submit">{busy ? "Saving…" : initial.billId ? "Update bill" : "Save bill"}</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function CustomerForm({ initial, meta, onSaved, onCancel }) {
  const editing = Boolean(initial?.id);
  const [form, setForm] = useState({
    id: initial?.id || "",
    name: initial?.name || "",
    phone: initial?.phone || "",
    address: initial?.address || "",
    serviceType: initial?.service_type || "Pool",
    equipmentModel: initial?.equipment_model || "",
    billingPlan: initial?.billing_plan || "8-Service",
    rate: initial?.rate ?? "",
    startDate: initial?.start_date || "",
    openingCount: initial?.opening_count ?? 0,
    status: initial?.status || "Active",
    notes: initial?.notes || "",
    paymentPending: Boolean(initial?.payment_pending),
    flaggedAmount: initial?.flagged_amount ?? "",
    nextBillDate: initial?.next_bill_date || "",
    nextServiceDate: initial?.next_service_date || "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function set(key, value) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (key === "serviceType") {
        next.billingPlan = value === "Pool" ? "8-Service" : (current.billingPlan === "8-Service" ? "Monthly" : current.billingPlan);
      }
      return next;
    });
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = { ...form, rate: form.rate === "" ? "" : form.rate, flaggedAmount: form.flaggedAmount === "" ? null : form.flaggedAmount };
      const result = editing
        ? await api(`/api/customers/${initial.id}`, { method: "PUT", body: payload })
        : await api("/api/customers", { method: "POST", body: payload });
      onSaved(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const plans = form.serviceType === "Pool" ? ["8-Service"] : ["Monthly", "Quarterly", "Half-Yearly", "Annual", "On Call"];
  return (
    <form className="form" onSubmit={submit}>
      <div className="field">
        <label htmlFor="c-id">Customer ID</label>
        <input id="c-id" value={form.id} disabled={editing} onChange={(event) => set("id", event.target.value)} placeholder={form.serviceType === "Pool" ? meta?.nextPoolId || "C008" : meta?.nextFilterId || "FS-116"} />
      </div>
      <div className="field">
        <label htmlFor="c-name">Name</label>
        <input id="c-name" required value={form.name} onChange={(event) => set("name", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="c-phone">Phone</label>
        <input id="c-phone" value={form.phone} onChange={(event) => set("phone", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="c-address">Address / area</label>
        <input id="c-address" value={form.address} onChange={(event) => set("address", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="c-type">Service type</label>
        <select id="c-type" value={form.serviceType} onChange={(event) => set("serviceType", event.target.value)}>
          <option>Pool</option>
          <option>Filter</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="c-model">Filter / equipment model</label>
        <input id="c-model" value={form.equipmentModel} onChange={(event) => set("equipmentModel", event.target.value)} placeholder={form.serviceType === "Filter" ? "Sand Filter / Softener" : "Pool equipment"} />
      </div>
      <div className="field">
        <label htmlFor="c-plan">Billing plan</label>
        <select id="c-plan" value={form.billingPlan} onChange={(event) => set("billingPlan", event.target.value)}>
          {plans.map((plan) => <option key={plan} value={plan}>{planLabel(plan)}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="c-rate">Rate (PKR)</label>
        <input id="c-rate" inputMode="decimal" value={form.rate} onChange={(event) => set("rate", event.target.value)} placeholder={form.serviceType === "Pool" ? "Per 8 services" : "Per billing cycle"} />
      </div>
      <div className="field">
        <label htmlFor="c-start">Start date</label>
        <input id="c-start" type="date" value={form.startDate || ""} onChange={(event) => set("startDate", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="c-open">Opening service count</label>
        <input id="c-open" type="number" min="0" value={form.openingCount} onChange={(event) => set("openingCount", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="c-status">Status</label>
        <select id="c-status" value={form.status} onChange={(event) => set("status", event.target.value)}>
          <option>Active</option>
          <option>Inactive</option>
          <option>Service Only</option>
        </select>
      </div>
      <label className="check"><input type="checkbox" checked={form.paymentPending} onChange={(event) => set("paymentPending", event.target.checked)} /> Payment pending flag</label>
      {form.paymentPending ? (
        <div className="field">
          <label htmlFor="c-flag">Flagged amount (PKR)</label>
          <input id="c-flag" inputMode="decimal" value={form.flaggedAmount} onChange={(event) => set("flaggedAmount", event.target.value)} placeholder="Leave blank if the amount is not on file" />
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="c-billdate">Next bill date</label>
        <input id="c-billdate" type="date" value={form.nextBillDate || ""} onChange={(event) => set("nextBillDate", event.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="c-nextdate">Next service date</label>
        <input id="c-nextdate" type="date" value={form.nextServiceDate || ""} onChange={(event) => set("nextServiceDate", event.target.value)} />
        {editing && initial?.next_service_source === "estimated" ? <span className="muted">Currently estimated from the last visit. Saving a date makes it a scheduled visit.</span> : null}
      </div>
      <div className="field">
        <label htmlFor="c-notes">Notes</label>
        <textarea id="c-notes" rows="3" value={form.notes} onChange={(event) => set("notes", event.target.value)} />
      </div>
      {error ? <p className="form-error">{error}</p> : null}
      <div className="actions">
        <button className="btn primary" disabled={busy} type="submit">{busy ? "Saving…" : editing ? "Save customer" : "Add customer"}</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
      {editing ? <p className="muted">Last visit {longDate(initial.last_visit_date)} · {initial.progress?.label}</p> : null}
    </form>
  );
}
