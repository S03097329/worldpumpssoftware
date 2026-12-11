import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  COMPANY,
  PLANS,
  areaGroup,
  cycleProgress,
  diffDays,
  duePhrase,
  isISODate,
  monthParts,
  parseFlaggedAmount,
  reminderBucket,
  suggestNextServiceDate,
  suggestPeriod,
  thresholdFor,
  todayISO,
  weekdayLong,
} from "./logic.js";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  area_group TEXT NOT NULL DEFAULT 'Other',
  service_type TEXT NOT NULL,
  equipment_model TEXT NOT NULL DEFAULT '',
  billing_plan TEXT NOT NULL,
  rate REAL,
  start_date TEXT,
  opening_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT NOT NULL DEFAULT '',
  payment_pending INTEGER NOT NULL DEFAULT 0,
  flagged_amount REAL,
  next_bill_date TEXT,
  next_service_date TEXT,
  next_service_source TEXT,
  billable INTEGER NOT NULL DEFAULT 1,
  billed_service_units INTEGER NOT NULL DEFAULT 0,
  visit_interval_days INTEGER,
  total_services INTEGER NOT NULL DEFAULT 0,
  services_since_bill INTEGER NOT NULL DEFAULT 0,
  unbilled_cycles INTEGER NOT NULL DEFAULT 0,
  last_visit_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_date TEXT NOT NULL,
  month_label TEXT NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  service_type TEXT NOT NULL,
  technician TEXT NOT NULL DEFAULT '',
  work_done TEXT NOT NULL,
  parts_used TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  next_service_date TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_no TEXT NOT NULL UNIQUE,
  bill_date TEXT,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  period_covered TEXT NOT NULL DEFAULT '',
  amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  covers_cycle INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_logs_customer ON service_logs(customer_id, service_date);
CREATE INDEX IF NOT EXISTS idx_logs_date ON service_logs(service_date);
CREATE INDEX IF NOT EXISTS idx_bills_customer ON bills(customer_id, status);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`;

export function openDatabase(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON");
  if (file !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

function nowStamp() {
  return new Date().toISOString();
}

function plain(row) {
  return row ? { ...row } : null;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function decorateCustomer(row, extras = {}) {
  const customer = { ...row, ...extras };
  const progress = cycleProgress(customer);
  const unpaidCount = customer.unpaid_count || 0;
  const unpaidTotal = customer.unpaid_total || 0;
  let paymentState = "Clear";
  if (!customer.billable) paymentState = "Not billed";
  else if (unpaidCount > 0) paymentState = "Unpaid";
  else if (customer.payment_pending) paymentState = "Payment pending";
  else if (progress.cyclesDue > 0) paymentState = "Bill due";
  return {
    ...customer,
    progress,
    payment_state: paymentState,
    unpaid_count: unpaidCount,
    unpaid_total: unpaidTotal,
  };
}

function customerSelect() {
  return `SELECT c.*,
      (SELECT COUNT(*) FROM bills b WHERE b.customer_id = c.id AND b.status = 'Unpaid') AS unpaid_count,
      (SELECT COALESCE(SUM(amount), 0) FROM bills b WHERE b.customer_id = c.id AND b.status = 'Unpaid') AS unpaid_total
    FROM customers c`;
}

export function recomputeCustomer(db, id) {
  const current = plain(db.prepare("SELECT * FROM customers WHERE id = ?").get(id));
  if (!current) return null;
  const logs = db
    .prepare("SELECT * FROM service_logs WHERE customer_id = ? ORDER BY service_date ASC, id ASC")
    .all(id)
    .map(plain);
  const total = (current.opening_count || 0) + logs.length;
  const last = logs.length ? logs[logs.length - 1].service_date : null;
  const threshold = current.billable ? thresholdFor(current.billing_plan) : null;
  const unbilled = Math.max(0, total - (current.billed_service_units || 0));
  let cycles = 0;
  let since = unbilled;
  if (current.billable && threshold) {
    cycles = Math.floor(unbilled / threshold);
    since = unbilled % threshold;
  } else if (!current.billable) {
    cycles = 0;
    since = logs.length;
  }
  let next = current.next_service_date;
  let source = current.next_service_source;
  const latest = logs[logs.length - 1];
  if (latest?.next_service_date) {
    next = latest.next_service_date;
    source = "scheduled";
  } else if ((current.service_type === "Pool" || current.billing_plan === "8-Service") && last && source !== "scheduled") {
    next = addDaysSafe(last, current.visit_interval_days || 7);
    source = "estimated";
  }
  db.prepare(
    `UPDATE customers
     SET total_services = ?, services_since_bill = ?, unbilled_cycles = ?, last_visit_date = ?,
         next_service_date = ?, next_service_source = ?, updated_at = ?
     WHERE id = ?`,
  ).run(total, since, cycles, last, next, source, nowStamp(), id);
  return getCustomer(db, id);
}

function addDaysSafe(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function seedIfEmpty(db) {
  const existing = num(db.prepare("SELECT COUNT(*) AS n FROM customers").get().n);
  if (existing > 0) {
    return { seeded: false, customers: existing };
  }
  const data = JSON.parse(fs.readFileSync(new URL("./seed-data.json", import.meta.url), "utf8"));
  transaction(db, () => {
    for (const customer of data.customers) insertCustomerRow(db, customer);
    for (const log of data.service_logs) insertLogRow(db, log);
    for (const bill of data.bills) insertBillRow(db, bill);
    for (const customer of data.customers) recomputeCustomer(db, customer.id);
  });
  return {
    seeded: true,
    customers: data.customers.length,
    services: data.service_logs.length,
    bills: data.bills.length,
  };
}

function insertCustomerRow(db, input) {
  const ts = nowStamp();
  const notes = input.notes || "";
  const pending = input.payment_pending ? 1 : 0;
  db.prepare(
    `INSERT INTO customers (
      id, name, phone, address, area_group, service_type, equipment_model, billing_plan, rate,
      start_date, opening_count, status, notes, payment_pending, flagged_amount, next_bill_date,
      next_service_date, next_service_source, billable, billed_service_units, visit_interval_days,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.name,
    input.phone || "",
    input.address || "",
    input.area_group || areaGroup(input.address),
    input.service_type,
    input.equipment_model || "",
    input.billing_plan,
    input.rate ?? null,
    input.start_date || null,
    input.opening_count || 0,
    input.status || "Active",
    notes,
    pending,
    pending ? (input.flagged_amount ?? parseFlaggedAmount(notes)) : null,
    input.next_bill_date || null,
    input.next_service_date || null,
    input.next_service_source || null,
    input.billable === 0 ? 0 : 1,
    input.billed_service_units || 0,
    input.visit_interval_days ?? (input.service_type === "Pool" ? 7 : null),
    ts,
    ts,
  );
}

function insertLogRow(db, input) {
  const parts = monthParts(input.service_date);
  db.prepare(
    `INSERT INTO service_logs (
      service_date, month_label, year, month, customer_id, service_type, technician,
      work_done, parts_used, notes, next_service_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.service_date,
    parts.label,
    parts.year,
    parts.month,
    input.customer_id,
    input.service_type,
    input.technician || "",
    input.work_done,
    input.parts_used || "",
    input.notes || "",
    input.next_service_date || null,
    nowStamp(),
  );
}

function insertBillRow(db, input) {
  db.prepare(
    `INSERT INTO bills (
      bill_no, bill_date, customer_id, period_covered, amount, status, covers_cycle, notes, created_at, paid_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    String(input.bill_no),
    input.bill_date || null,
    input.customer_id,
    input.period_covered || "",
    input.amount || 0,
    input.status === "Paid" ? "Paid" : "Unpaid",
    input.covers_cycle ? 1 : 0,
    input.notes || "",
    nowStamp(),
    input.status === "Paid" ? nowStamp() : null,
  );
}

export function transaction(db, fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already closed */
    }
    throw error;
  }
}

export function getCustomer(db, id) {
  const row = plain(db.prepare(`${customerSelect()} WHERE c.id = ?`).get(id));
  return row ? decorateCustomer(row) : null;
}

export function listCustomers(db, filters = {}) {
  const rows = db
    .prepare(`${customerSelect()} ORDER BY CASE c.service_type WHEN 'Pool' THEN 0 ELSE 1 END, c.id`)
    .all()
    .map((row) => decorateCustomer(plain(row)));
  const q = (filters.q || "").trim().toLowerCase();
  return rows.filter((customer) => {
    if (q) {
      const hay = [customer.id, customer.name, customer.phone, customer.address, customer.notes, customer.equipment_model, customer.area_group]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.serviceType && customer.service_type !== filters.serviceType) return false;
    if (filters.plan && customer.billing_plan !== filters.plan) return false;
    if (filters.area && customer.area_group !== filters.area) return false;
    if (filters.status && customer.status !== filters.status) return false;
    if (filters.payment === "attention" && customer.payment_state === "Clear") return false;
    if (filters.payment === "pending" && !["Unpaid", "Payment pending", "Bill due"].includes(customer.payment_state)) return false;
    if (filters.payment === "clear" && customer.payment_state !== "Clear") return false;
    if (filters.payment === "flag" && !customer.payment_pending) return false;
    if (filters.payment === "unpaid" && !(customer.unpaid_count > 0)) return false;
    if (filters.payment === "cycle" && !(customer.unbilled_cycles > 0)) return false;
    return true;
  });
}

export function getCustomerDetail(db, id) {
  const customer = getCustomer(db, id);
  if (!customer) return null;
  const logs = db
    .prepare("SELECT * FROM service_logs WHERE customer_id = ? ORDER BY service_date DESC, id DESC")
    .all(id)
    .map(plain);
  const bills = db
    .prepare("SELECT * FROM bills WHERE customer_id = ? ORDER BY COALESCE(bill_date, created_at) DESC, id DESC")
    .all(id)
    .map(plain);
  const groups = [];
  for (const log of logs) {
    let group = groups.find((item) => item.month === log.month_label);
    if (!group) {
      group = { month: log.month_label, year: log.year, monthNumber: log.month, entries: [] };
      groups.push(group);
    }
    group.entries.push(log);
  }
  return { customer, logs, logsByMonth: groups, bills };
}

function cleanText(value, max = 2000) {
  return String(value ?? "").trim().slice(0, max);
}

function assertPlan(plan) {
  if (!PLANS.includes(plan)) throw new HttpError(400, "Choose a billing plan.");
}

function assertServiceType(type) {
  if (type !== "Pool" && type !== "Filter") throw new HttpError(400, "Service type must be Pool or Filter.");
}

export function nextCustomerId(db, serviceType) {
  const rows = db.prepare("SELECT id FROM customers").all();
  let max = 0;
  const pool = serviceType === "Pool";
  const re = pool ? /^C(\d+)$/ : /^FS-(\d+)$/;
  for (const row of rows) {
    const match = re.exec(row.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  const n = String(max + 1).padStart(3, "0");
  return pool ? `C${n}` : `FS-${n}`;
}

export function createCustomer(db, body) {
  const serviceType = body.serviceType || body.service_type;
  assertServiceType(serviceType);
  const plan = body.billingPlan || body.billing_plan || (serviceType === "Pool" ? "8-Service" : "Monthly");
  assertPlan(plan);
  if (serviceType === "Pool" && plan !== "8-Service") {
    throw new HttpError(400, "Pool customers use the 8-service billing plan.");
  }
  const name = cleanText(body.name, 180);
  if (!name) throw new HttpError(400, "Customer name is required.");
  let id = cleanText(body.id || body.customerId, 20);
  if (!id) id = nextCustomerId(db, serviceType);
  if (!/^[A-Za-z][A-Za-z0-9-]{1,20}$/.test(id)) throw new HttpError(400, "Customer ID must look like C001 or FS-001.");
  if (db.prepare("SELECT id FROM customers WHERE id = ?").get(id)) {
    throw new HttpError(409, `Customer ${id} already exists.`);
  }
  const address = cleanText(body.address, 240);
  const notes = cleanText(body.notes, 4000);
  const pending = body.paymentPending || body.payment_pending ? 1 : 0;
  const status = cleanText(body.status || "Active", 40) || "Active";
  const billable = status === "Service Only" || body.billable === 0 || body.billable === false ? 0 : 1;
  const nextBill = blankDate(body.nextBillDate ?? body.next_bill_date);
  const nextService = blankDate(body.nextServiceDate ?? body.next_service_date) || (plan !== "On Call" && plan !== "8-Service" ? nextBill : null);
  insertCustomerRow(db, {
    id,
    name,
    phone: cleanText(body.phone, 40),
    address,
    service_type: serviceType,
    equipment_model: cleanText(body.equipmentModel ?? body.equipment_model, 160),
    billing_plan: plan,
    rate: parseRate(body.rate),
    start_date: blankDate(body.startDate ?? body.start_date),
    opening_count: Math.max(0, Math.round(num(body.openingCount ?? body.opening_count))),
    status,
    notes,
    payment_pending: pending,
    flagged_amount: pending ? parseRate(body.flaggedAmount ?? body.flagged_amount) ?? parseFlaggedAmount(notes) : null,
    next_bill_date: nextBill,
    next_service_date: nextService,
    next_service_source: nextService ? "scheduled" : null,
    billable,
    billed_service_units: Math.max(0, Math.round(num(body.billedServiceUnits ?? body.billed_service_units))),
    visit_interval_days: serviceType === "Pool" ? Math.max(1, Math.round(num(body.visitIntervalDays || 7))) : null,
  });
  return getCustomer(db, id);
}

export function updateCustomer(db, id, body) {
  const existing = plain(db.prepare("SELECT * FROM customers WHERE id = ?").get(id));
  if (!existing) throw new HttpError(404, "Customer not found.");
  const serviceType = body.serviceType || body.service_type || existing.service_type;
  assertServiceType(serviceType);
  const plan = body.billingPlan || body.billing_plan || existing.billing_plan;
  assertPlan(plan);
  if (serviceType === "Pool" && plan !== "8-Service") throw new HttpError(400, "Pool customers use the 8-service billing plan.");
  const name = cleanText(body.name ?? existing.name, 180);
  if (!name) throw new HttpError(400, "Customer name is required.");
  const address = cleanText(body.address ?? existing.address, 240);
  const notes = cleanText(body.notes ?? existing.notes, 4000);
  const pending = body.paymentPending != null || body.payment_pending != null
    ? (body.paymentPending || body.payment_pending ? 1 : 0)
    : existing.payment_pending;
  const status = cleanText(body.status ?? existing.status, 40) || "Active";
  const billable = status === "Service Only" ? 0 : body.billable === 0 || body.billable === false ? 0 : 1;
  const nextBill = body.nextBillDate !== undefined || body.next_bill_date !== undefined
    ? blankDate(body.nextBillDate ?? body.next_bill_date)
    : existing.next_bill_date;
  let nextService = existing.next_service_date;
  let source = existing.next_service_source;
  if (body.nextServiceDate !== undefined || body.next_service_date !== undefined) {
    nextService = blankDate(body.nextServiceDate ?? body.next_service_date);
    source = nextService ? "scheduled" : null;
  }
  const flagged = pending
    ? parseRate(body.flaggedAmount ?? body.flagged_amount) ?? existing.flagged_amount ?? parseFlaggedAmount(notes)
    : null;
  db.prepare(
    `UPDATE customers SET
      name=?, phone=?, address=?, area_group=?, service_type=?, equipment_model=?, billing_plan=?, rate=?,
      start_date=?, opening_count=?, status=?, notes=?, payment_pending=?, flagged_amount=?, next_bill_date=?,
      next_service_date=?, next_service_source=?, billable=?, visit_interval_days=?, updated_at=?
     WHERE id=?`,
  ).run(
    name,
    cleanText(body.phone ?? existing.phone, 40),
    address,
    areaGroup(address),
    serviceType,
    cleanText(body.equipmentModel ?? body.equipment_model ?? existing.equipment_model, 160),
    plan,
    body.rate === "" ? null : body.rate != null ? parseRate(body.rate) : existing.rate,
    body.startDate !== undefined || body.start_date !== undefined ? blankDate(body.startDate ?? body.start_date) : existing.start_date,
    body.openingCount != null || body.opening_count != null
      ? Math.max(0, Math.round(num(body.openingCount ?? body.opening_count)))
      : existing.opening_count,
    status,
    notes,
    pending,
    flagged,
    nextBill,
    nextService,
    source,
    billable,
    serviceType === "Pool" ? existing.visit_interval_days || 7 : null,
    nowStamp(),
    id,
  );
  return recomputeCustomer(db, id);
}

function parseRate(value) {
  if (value == null || value === "") return null;
  const n = Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0) throw new HttpError(400, "Amount must be a positive number.");
  return Math.round(n * 100) / 100;
}

function blankDate(value) {
  if (value == null || value === "") return null;
  const iso = String(value).slice(0, 10);
  if (!isISODate(iso)) throw new HttpError(400, `Date must be YYYY-MM-DD (received ${value}).`);
  return iso;
}

export function createService(db, body) {
  const customerId = body.customerId || body.customer_id;
  const customer = plain(db.prepare("SELECT * FROM customers WHERE id = ?").get(customerId));
  if (!customer) throw new HttpError(404, "Choose a customer on file.");
  const serviceDate = blankDate(body.serviceDate || body.service_date);
  if (!serviceDate) throw new HttpError(400, "Service date is required.");
  const work = cleanText(body.workDone ?? body.work_done, 2000);
  if (!work) throw new HttpError(400, "Describe the work done.");
  const next = body.nextServiceDate !== undefined || body.next_service_date !== undefined
    ? blankDate(body.nextServiceDate ?? body.next_service_date)
    : suggestNextServiceDate(customer, serviceDate);
  const serviceType = body.serviceType || body.service_type || customer.service_type;
  assertServiceType(serviceType);
  const info = transaction(db, () => {
    insertLogRow(db, {
      service_date: serviceDate,
      customer_id: customer.id,
      service_type: serviceType,
      technician: cleanText(body.technician, 120),
      work_done: work,
      parts_used: cleanText(body.partsUsed ?? body.parts_used, 500),
      notes: cleanText(body.notes, 2000),
      next_service_date: next,
    });
    const id = Number(db.prepare("SELECT last_insert_rowid() AS id").get().id);
    const updated = recomputeCustomer(db, customer.id);
    return { id, updated };
  });
  return {
    service: plain(db.prepare("SELECT * FROM service_logs WHERE id = ?").get(info.id)),
    customer: info.updated,
  };
}

export function updateService(db, id, body) {
  const existing = plain(db.prepare("SELECT * FROM service_logs WHERE id = ?").get(id));
  if (!existing) throw new HttpError(404, "Service log not found.");
  const serviceDate = body.serviceDate || body.service_date ? blankDate(body.serviceDate || body.service_date) : existing.service_date;
  const parts = monthParts(serviceDate);
  const work = cleanText(body.workDone ?? body.work_done ?? existing.work_done, 2000);
  if (!work) throw new HttpError(400, "Describe the work done.");
  const next = body.nextServiceDate !== undefined || body.next_service_date !== undefined
    ? blankDate(body.nextServiceDate ?? body.next_service_date)
    : existing.next_service_date;
  db.prepare(
    `UPDATE service_logs
     SET service_date=?, month_label=?, year=?, month=?, technician=?, work_done=?, parts_used=?, notes=?, next_service_date=?, service_type=?
     WHERE id=?`,
  ).run(
    serviceDate,
    parts.label,
    parts.year,
    parts.month,
    cleanText(body.technician ?? existing.technician, 120),
    work,
    cleanText(body.partsUsed ?? body.parts_used ?? existing.parts_used, 500),
    cleanText(body.notes ?? existing.notes, 2000),
    next,
    body.serviceType || body.service_type || existing.service_type,
    id,
  );
  const customer = recomputeCustomer(db, existing.customer_id);
  return { service: plain(db.prepare("SELECT * FROM service_logs WHERE id = ?").get(id)), customer };
}

export function deleteService(db, id) {
  const existing = plain(db.prepare("SELECT * FROM service_logs WHERE id = ?").get(id));
  if (!existing) throw new HttpError(404, "Service log not found.");
  db.prepare("DELETE FROM service_logs WHERE id = ?").run(id);
  recomputeCustomer(db, existing.customer_id);
  return { ok: true };
}

export function listServices(db, filters = {}) {
  const rows = db
    .prepare(
      `SELECT s.*, c.name AS customer_name, c.address AS customer_address, c.billing_plan
       FROM service_logs s JOIN customers c ON c.id = s.customer_id
       ORDER BY s.service_date DESC, s.id DESC`,
    )
    .all()
    .map(plain);
  const q = (filters.q || "").trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.customerId && row.customer_id !== filters.customerId) return false;
    if (filters.serviceType && row.service_type !== filters.serviceType) return false;
    if (filters.technician && row.technician !== filters.technician) return false;
    if (filters.year && String(row.year) !== String(filters.year)) return false;
    if (filters.month && String(row.month) !== String(filters.month) && row.month_label !== filters.month) return false;
    if (q) {
      const hay = [row.customer_name, row.customer_id, row.work_done, row.notes, row.technician, row.parts_used, row.month_label]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function nextBillNo(db) {
  const rows = db.prepare("SELECT bill_no FROM bills").all();
  let max = 18100;
  for (const row of rows) {
    const n = Number.parseInt(row.bill_no, 10);
    if (Number.isFinite(n)) max = Math.max(max, n);
  }
  return String(max + 1);
}

export function listBills(db, filters = {}) {
  const rows = db
    .prepare(
      `SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address,
              c.service_type, c.billing_plan, c.area_group
       FROM bills b JOIN customers c ON c.id = b.customer_id
       ORDER BY CASE b.status WHEN 'Unpaid' THEN 0 ELSE 1 END, b.id DESC`,
    )
    .all()
    .map(plain);
  return rows.filter((row) => {
    if (filters.status && row.status !== filters.status) return false;
    if (filters.customerId && row.customer_id !== filters.customerId) return false;
    if (filters.q) {
      const hay = [row.bill_no, row.customer_name, row.customer_id, row.period_covered, row.status].join(" ").toLowerCase();
      if (!hay.includes(filters.q.trim().toLowerCase())) return false;
    }
    return true;
  });
}

export function getBill(db, id) {
  const row = plain(
    db
      .prepare(
        `SELECT b.*, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address,
                c.service_type, c.billing_plan, c.equipment_model, c.area_group, c.id AS customer_code
         FROM bills b JOIN customers c ON c.id = b.customer_id
         WHERE b.id = ?`,
      )
      .get(id),
  );
  return row;
}

export function createBill(db, body) {
  const customerId = body.customerId || body.customer_id;
  const customer = plain(db.prepare("SELECT * FROM customers WHERE id = ?").get(customerId));
  if (!customer) throw new HttpError(404, "Choose a customer on file.");
  const amount = parseRate(body.amount);
  if (amount == null) throw new HttpError(400, "Bill amount is required.");
  const status = body.status === "Paid" ? "Paid" : "Unpaid";
  let billNo = cleanText(body.billNo || body.bill_no, 40);
  if (!billNo) billNo = nextBillNo(db);
  if (db.prepare("SELECT id FROM bills WHERE bill_no = ?").get(billNo)) {
    throw new HttpError(409, `Bill number ${billNo} already exists.`);
  }
  const live = getCustomer(db, customer.id);
  const cover = Boolean(body.coverCycle || body.covers_cycle) && live.unbilled_cycles > 0 && live.billable;
  const clearFlag = body.clearFlag !== false && body.clear_flag !== false;
  const providedDate = body.billDate ?? body.bill_date;
  const billDate = providedDate ? blankDate(providedDate) : null;
  const info = transaction(db, () => {
    if (cover) {
      const step = thresholdFor(customer.billing_plan) || 1;
      db.prepare("UPDATE customers SET billed_service_units = billed_service_units + ? WHERE id = ?").run(step, customer.id);
    }
    if (clearFlag && customer.payment_pending) {
      db.prepare("UPDATE customers SET payment_pending = 0 WHERE id = ?").run(customer.id);
    }
    insertBillRow(db, {
      bill_no: billNo,
      bill_date: billDate || (providedDate === undefined ? todayISO() : null),
      customer_id: customer.id,
      period_covered: cleanText(body.periodCovered ?? body.period_covered ?? suggestPeriod(live), 240),
      amount,
      status,
      covers_cycle: cover ? 1 : 0,
      notes: cleanText(body.notes, 2000),
    });
    const id = Number(db.prepare("SELECT last_insert_rowid() AS id").get().id);
    recomputeCustomer(db, customer.id);
    return id;
  });
  return getBill(db, info);
}

export function updateBill(db, id, body) {
  const existing = plain(db.prepare("SELECT * FROM bills WHERE id = ?").get(id));
  if (!existing) throw new HttpError(404, "Bill not found.");
  const status = body.status ? (body.status === "Paid" ? "Paid" : "Unpaid") : existing.status;
  const amount = body.amount != null ? parseRate(body.amount) : existing.amount;
  const billNo = cleanText(body.billNo || body.bill_no || existing.bill_no, 40);
  const clash = db.prepare("SELECT id FROM bills WHERE bill_no = ? AND id <> ?").get(billNo, id);
  if (clash) throw new HttpError(409, `Bill number ${billNo} already exists.`);
  db.prepare(
    `UPDATE bills SET bill_no=?, bill_date=?, period_covered=?, amount=?, status=?, notes=?, paid_at=? WHERE id=?`,
  ).run(
    billNo,
    body.billDate !== undefined || body.bill_date !== undefined ? blankDate(body.billDate ?? body.bill_date) : existing.bill_date,
    cleanText(body.periodCovered ?? body.period_covered ?? existing.period_covered, 240),
    amount,
    status,
    cleanText(body.notes ?? existing.notes, 2000),
    status === "Paid" ? existing.paid_at || nowStamp() : null,
    id,
  );
  return getBill(db, id);
}

export function markBillPaid(db, id, paid = true) {
  return updateBill(db, id, { status: paid ? "Paid" : "Unpaid" });
}

export function deleteBill(db, id) {
  const existing = plain(db.prepare("SELECT * FROM bills WHERE id = ?").get(id));
  if (!existing) throw new HttpError(404, "Bill not found.");
  transaction(db, () => {
    if (existing.covers_cycle) {
      const customer = plain(db.prepare("SELECT * FROM customers WHERE id = ?").get(existing.customer_id));
      const step = thresholdFor(customer.billing_plan) || 1;
      const nextUnits = Math.max(0, (customer.billed_service_units || 0) - step);
      db.prepare("UPDATE customers SET billed_service_units = ? WHERE id = ?").run(nextUnits, customer.id);
    }
    db.prepare("DELETE FROM bills WHERE id = ?").run(id);
    recomputeCustomer(db, existing.customer_id);
  });
  return { ok: true };
}

function paymentDraft(customer) {
  const cycles = customer.unbilled_cycles || 0;
  const amount = cycles > 0 && customer.rate ? customer.rate : customer.flagged_amount ?? (customer.rate && cycles > 0 ? customer.rate : null);
  let period = "Outstanding balance";
  if (cycles > 0) period = suggestPeriod(customer);
  else if (customer.next_bill_date) period = `${customer.billing_plan} bill · ${monthParts(customer.next_bill_date).label}`;
  return {
    customerId: customer.id,
    amount: amount ?? null,
    period,
    coverCycle: cycles > 0,
    clearFlag: Boolean(customer.payment_pending),
    status: "Unpaid",
  };
}

export function getDashboard(db, today = todayISO()) {
  const customers = listCustomers(db);
  const logs = db.prepare("SELECT service_date FROM service_logs").all();
  const monthKey = today.slice(0, 7);
  const servicesThisMonth = logs.filter((row) => String(row.service_date).startsWith(monthKey)).length;
  const serviceReminders = [];
  for (const customer of customers) {
    if (customer.status === "Inactive") continue;
    if (!customer.next_service_date) continue;
    const days = diffDays(today, customer.next_service_date);
    if (days > 45) continue;
    const bucket = reminderBucket(days, customer.next_service_date);
    serviceReminders.push({
      customerId: customer.id,
      name: customer.name,
      phone: customer.phone,
      address: customer.address,
      area: customer.area_group,
      serviceType: customer.service_type,
      billingPlan: customer.billing_plan,
      nextServiceDate: customer.next_service_date,
      source: customer.next_service_source || "scheduled",
      daysUntil: days,
      dueLabel: duePhrase(days),
      bucket: bucket.key,
      bucketTitle: bucket.title,
      progressLabel: customer.progress.label,
      cycleStatus: customer.progress.status,
      lastVisitDate: customer.last_visit_date,
    });
  }
  serviceReminders.sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name));

  const paymentReminders = [];
  for (const customer of customers) {
    if (!customer.billable || customer.status === "Inactive") continue;
    const reasons = [];
    if (customer.unpaid_count > 0) reasons.push("unpaid");
    if (customer.unbilled_cycles > 0) reasons.push("cycle");
    if (customer.payment_pending) reasons.push("flag");
    const billDateDue = customer.next_bill_date && customer.next_bill_date <= today && customer.billing_plan !== "8-Service" && customer.billing_plan !== "On Call";
    if (billDateDue && !reasons.includes("cycle")) reasons.push("bill_date");
    if (!reasons.length) continue;
    const unpaidBills = db
      .prepare("SELECT id, bill_no, amount, period_covered, bill_date FROM bills WHERE customer_id = ? AND status = 'Unpaid' ORDER BY id")
      .all(customer.id)
      .map(plain);
    let amount = unpaidBills.reduce((sum, bill) => sum + (bill.amount || 0), 0);
    let known = true;
    if (reasons.includes("cycle")) {
      if (customer.rate) amount += customer.rate * customer.unbilled_cycles;
      else known = false;
    }
    if (reasons.includes("flag") && customer.unpaid_count === 0 && !reasons.includes("cycle")) {
      if (customer.flagged_amount) amount += customer.flagged_amount;
      else known = false;
    }
    if (reasons.includes("bill_date") && customer.unpaid_count === 0 && !reasons.includes("cycle") && !reasons.includes("flag")) {
      if (customer.rate) amount += customer.rate;
      else known = false;
    }
    paymentReminders.push({
      customerId: customer.id,
      name: customer.name,
      phone: customer.phone,
      address: customer.address,
      area: customer.area_group,
      serviceType: customer.service_type,
      billingPlan: customer.billing_plan,
      reasons,
      amount: known ? amount : amount || null,
      amountKnown: known && (amount > 0 || reasons.includes("unpaid")),
      notes: customer.notes,
      progressLabel: customer.progress.label,
      unpaidBills,
      draftBill: paymentDraft(customer),
    });
  }
  paymentReminders.sort((a, b) => (b.amount || 0) - (a.amount || 0) || a.name.localeCompare(b.name));

  const knownTotal = paymentReminders.reduce((sum, row) => sum + (row.amountKnown ? row.amount || 0 : 0), 0);
  const unknownAccounts = paymentReminders.filter((row) => !row.amountKnown).length;
  const pool = customers.filter((c) => c.service_type === "Pool").length;
  const filter = customers.filter((c) => c.service_type === "Filter").length;
  return {
    company: COMPANY,
    today,
    todayLabel: weekdayLong(today),
    monthLabel: monthParts(today).label,
    kpis: {
      totalCustomers: customers.length,
      poolCustomers: pool,
      filterCustomers: filter,
      dueServices: serviceReminders.length,
      overdueServices: serviceReminders.filter((row) => row.daysUntil < 0).length,
      dueThisWeek: serviceReminders.filter((row) => row.daysUntil >= 0 && row.daysUntil <= 7).length,
      pendingPaymentAccounts: paymentReminders.length,
      pendingPaymentTotal: knownTotal,
      pendingPaymentUnknown: unknownAccounts,
      servicesThisMonth,
    },
    serviceReminders,
    paymentReminders,
  };
}

export function getMeta(db) {
  const areas = db.prepare("SELECT DISTINCT area_group FROM customers ORDER BY area_group").all().map((row) => row.area_group);
  const technicians = db
    .prepare("SELECT DISTINCT technician FROM service_logs WHERE technician <> '' ORDER BY technician")
    .all()
    .map((row) => row.technician);
  const months = db
    .prepare("SELECT DISTINCT year, month, month_label FROM service_logs ORDER BY year DESC, month DESC")
    .all()
    .map(plain);
  const statuses = db.prepare("SELECT DISTINCT status FROM customers ORDER BY status").all().map((row) => row.status);
  return {
    company: COMPANY,
    today: todayISO(),
    plans: PLANS,
    areas,
    technicians,
    months,
    statuses,
    serviceTypes: ["Pool", "Filter"],
  };
}

export function exportRows(db) {
  const customers = listCustomers(db).map((c) => ({
    "Customer ID": c.id,
    "Customer Name": c.name,
    Phone: c.phone,
    "Address/Area": c.address,
    "Area Group": c.area_group,
    "Service Type": c.service_type,
    "Filter/Equipment Model": c.equipment_model,
    "Billing Plan": c.billing_plan,
    "Rate (PKR)": c.rate ?? "",
    "Start Date": c.start_date || "",
    "Opening Service Count": c.opening_count,
    "Total Services": c.total_services,
    "Services Since Last Bill": c.services_since_bill,
    "Unbilled Cycles": c.unbilled_cycles,
    "Cycle Progress": c.progress.label,
    "Last Visit Date": c.last_visit_date || "",
    "Next Service Date": c.next_service_date || "",
    "Next Bill Date": c.next_bill_date || "",
    Status: c.status,
    "Payment State": c.payment_state,
    "Payment Pending": c.payment_pending ? "PAYMENT PENDING" : "OK",
    Notes: c.notes,
  }));
  const services = listServices(db).map((s) => ({
    Date: s.service_date,
    Month: s.month_label,
    "Customer ID": s.customer_id,
    "Customer Name": s.customer_name,
    "Service Type": s.service_type,
    Technician: s.technician,
    "Work Done": s.work_done,
    "Parts Used": s.parts_used,
    Notes: s.notes,
    "Next Scheduled Service": s.next_service_date || "",
  }));
  const bills = listBills(db).map((b) => ({
    "Bill No": b.bill_no,
    Date: b.bill_date || "",
    "Customer ID": b.customer_id,
    "Customer Name": b.customer_name,
    "Services/Period Covered": b.period_covered,
    "Amount (PKR)": b.amount,
    Status: b.status,
  }));
  return { customers, services, bills };
}

export function setBilledUnits(db, id, units) {
  db.prepare("UPDATE customers SET billed_service_units = ? WHERE id = ?").run(Math.max(0, Math.round(units || 0)), id);
  return recomputeCustomer(db, id);
}

export function findCustomerByName(db, name) {
  if (!name) return null;
  const exact = plain(db.prepare("SELECT * FROM customers WHERE name = ?").get(String(name).trim()));
  if (exact) return exact;
  const lowered = String(name).trim().toLowerCase();
  return (
    db
      .prepare("SELECT * FROM customers")
      .all()
      .map(plain)
      .find((row) => row.name.toLowerCase() === lowered) || null
  );
}

export function customerIdTaken(db, id) {
  return Boolean(db.prepare("SELECT id FROM customers WHERE id = ?").get(id));
}
