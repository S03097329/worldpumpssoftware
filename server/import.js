import XLSX from "xlsx";
import {
  createBill,
  createCustomer,
  createService,
  customerIdTaken,
  findCustomerByName,
  getCustomer,
  setBilledUnits,
  updateBill,
  updateCustomer,
} from "./db.js";
import { HttpError } from "./db.js";
import { isISODate, monthLabel, parseFlaggedAmount, thresholdFor } from "./logic.js";

const CUSTOMER_ALIASES = {
  id: ["customer id", "customer code", "id", "code", "account"],
  name: ["customer name", "name", "client", "client name"],
  phone: ["phone", "mobile", "contact", "phone number"],
  address: ["address/area", "address/site", "address", "area", "site", "location"],
  model: ["filter type/model", "filter/equipment model", "filter type", "equipment", "model"],
  start: ["contract/service start date", "start date", "service start date"],
  rate: ["rate (pkr)", "rate per 8 services (pkr)", "rate", "amount"],
  status: ["customer status", "status"],
  notes: ["notes", "note"],
  plan: ["billing type", "billing plan", "plan"],
  nextBill: ["next bill date", "next bill month"],
  nextVisit: ["next scheduled visit", "next service", "next service date"],
  opening: ["services before tracker (opening count)", "opening service count", "opening count", "opening"],
  total: ["total services", "total visits"],
  since: ["services since last bill"],
  billsIssued: ["bills issued"],
  flag: ["billing flag", "payment", "payment flag", "payment pending"],
  serviceType: ["service type"],
  lastVisit: ["last visit date", "last visit"],
};

const SERVICE_ALIASES = {
  date: ["date", "timestamp", "service date"],
  name: ["customer name", "customer", "name"],
  id: ["customer id", "customer code"],
  work: ["work done", "work", "description"],
  technician: ["technician", "worker name", "worker", "technician/worker name"],
  parts: ["parts used", "parts"],
  notes: ["notes", "note"],
  next: ["next scheduled service", "next scheduled service date", "next service date"],
  type: ["service type"],
};

const BILL_ALIASES = {
  billNo: ["bill no", "bill number", "invoice no", "invoice"],
  date: ["date", "bill date"],
  name: ["customer name", "customer", "name"],
  id: ["customer id"],
  period: ["period covered", "services covered", "services/period covered", "services covered"],
  amount: ["amount (pkr)", "amount", "total"],
  status: ["status", "payment status"],
};

function normHeader(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[_/]+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pick(record, aliases) {
  const map = new Map(Object.keys(record).map((key) => [normHeader(key), record[key]]));
  for (const alias of aliases) {
    const key = normHeader(alias);
    if (map.has(key)) return map.get(key);
  }
  return undefined;
}

function asText(value) {
  if (value == null) return "";
  if (value instanceof Date) return excelDateToISO(value) || "";
  return String(value).trim();
}

function excelDateToISO(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, "0");
    const d = String(value.getDate()).padStart(2, "0");
    const iso = `${y}-${m}-${d}`;
    return isISODate(iso) ? iso : null;
  }
  if (typeof value === "number" && value > 20000 && value < 80000) {
    const utc = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
    return utc.toISOString().slice(0, 10);
  }
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
    const iso = text.slice(0, 10);
    return isISODate(iso) ? iso : null;
  }
  const named = /^(\d{1,2})[\/\-.\s]([A-Za-z]{3,9})[\/\-.\s](\d{4})$/.exec(text);
  if (named) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const month = months.indexOf(named[2].slice(0, 3).toLowerCase());
    if (month >= 0) {
      const iso = `${named[3]}-${String(month + 1).padStart(2, "0")}-${String(named[1]).padStart(2, "0")}`;
      return isISODate(iso) ? iso : null;
    }
  }
  const slash = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(text);
  if (slash) {
    const iso = `${slash[3]}-${String(slash[2]).padStart(2, "0")}-${String(slash[1]).padStart(2, "0")}`;
    return isISODate(iso) ? iso : null;
  }
  return null;
}

function asNumber(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const n = Number(String(value).replace(/,/g, "").replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function sheetMatrix(sheet) {
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: null, blankrows: false });
  if (!matrix.length) return [];
  const headers = (matrix[0] || []).map((cell) => (cell == null ? "" : String(cell).trim()));
  const records = [];
  for (const line of matrix.slice(1)) {
    if (!line || !line.some((cell) => cell != null && String(cell).trim() !== "")) continue;
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = line[index] == null ? null : line[index];
    });
    records.push(record);
  }
  return records;
}

function detectRole(sheetName, records) {
  const name = normHeader(sheetName);
  const headers = new Set(Object.keys(records[0] || {}).map(normHeader));
  const has = (...needles) => needles.some((needle) => headers.has(needle));
  if (name.includes("bill") || has("bill no", "invoice no")) return "bills";
  if (name.includes("service") || name.includes("log") || has("work done", "worker name", "timestamp")) return "services";
  if (name.includes("customer") || has("customer id", "customer name", "billing type")) return "customers";
  if (has("amount (pkr)", "status") && has("customer name")) return "bills";
  return "unknown";
}

function lifecycleStatus(value, notes) {
  const text = asText(value);
  if (/not a customer|service only/i.test(notes || "")) return "Service Only";
  if (/^active$/i.test(text)) return "Active";
  if (/^inactive$/i.test(text)) return "Inactive";
  if (/^service only$/i.test(text)) return "Service Only";
  return null;
}

function inferPlan(record) {
  const raw = asText(pick(record, CUSTOMER_ALIASES.plan));
  if (/^annual$/i.test(raw)) return "Annual";
  if (/^monthly$/i.test(raw)) return "Monthly";
  if (/quarter/i.test(raw)) return "Quarterly";
  if (/half/i.test(raw)) return "Half-Yearly";
  if (/on.?call/i.test(raw)) return "On Call";
  if (/8/.test(raw) && /service/i.test(raw)) return "8-Service";
  return raw || null;
}

function inferServiceType(record, plan) {
  const explicit = asText(pick(record, CUSTOMER_ALIASES.serviceType));
  if (/^pool$/i.test(explicit)) return "Pool";
  if (/^filter$/i.test(explicit)) return "Filter";
  const id = asText(pick(record, CUSTOMER_ALIASES.id));
  if (/^FS-/i.test(id)) return "Filter";
  if (plan && plan !== "8-Service") return "Filter";
  if (pick(record, CUSTOMER_ALIASES.opening) !== undefined || /per 8/.test(normHeader(Object.keys(record).join(" ")))) return "Pool";
  if (/^C\d+$/i.test(id)) return "Pool";
  if (plan === "8-Service") return "Pool";
  return null;
}

export function normalizeCustomerRecord(record) {
  const notes = asText(pick(record, CUSTOMER_ALIASES.notes));
  const plan = inferPlan(record);
  const serviceType = inferServiceType(record, plan);
  const id = asText(pick(record, CUSTOMER_ALIASES.id));
  const name = asText(pick(record, CUSTOMER_ALIASES.name));
  const flagRaw = asText(pick(record, CUSTOMER_ALIASES.flag));
  const hasFlagColumn = pick(record, CUSTOMER_ALIASES.flag) !== undefined;
  const paymentPending = hasFlagColumn ? /pending/i.test(flagRaw) : undefined;
  const opening = asNumber(pick(record, CUSTOMER_ALIASES.opening));
  const billsIssued = asNumber(pick(record, CUSTOMER_ALIASES.billsIssued));
  const resolvedPlan = plan || (serviceType === "Pool" ? "8-Service" : null);
  const status = lifecycleStatus(pick(record, CUSTOMER_ALIASES.status), notes) || (serviceType === "Pool" ? "Active" : null);
  const nextBill = excelDateToISO(pick(record, CUSTOMER_ALIASES.nextBill));
  const nextVisit = excelDateToISO(pick(record, CUSTOMER_ALIASES.nextVisit));
  const errors = [];
  if (!name && !id) errors.push("Missing customer name and ID");
  if (!serviceType) errors.push("Could not tell whether this is a pool or filter customer");
  if (serviceType === "Filter" && !resolvedPlan) errors.push("Missing billing plan");
  return {
    id: id || null,
    name: name || null,
    phone: asText(pick(record, CUSTOMER_ALIASES.phone)),
    address: asText(pick(record, CUSTOMER_ALIASES.address)),
    equipmentModel: asText(pick(record, CUSTOMER_ALIASES.model)),
    serviceType: serviceType || null,
    billingPlan: resolvedPlan,
    rate: asNumber(pick(record, CUSTOMER_ALIASES.rate)),
    startDate: excelDateToISO(pick(record, CUSTOMER_ALIASES.start)),
    openingCount: opening == null ? null : Math.round(opening),
    status: status || "Active",
    notes,
    paymentPending,
    flaggedAmount: paymentPending ? parseFlaggedAmount(notes) : null,
    nextBillDate: nextBill,
    nextServiceDate: nextVisit || (resolvedPlan && resolvedPlan !== "On Call" && resolvedPlan !== "8-Service" ? nextBill : nextVisit),
    billsIssued: billsIssued == null ? null : Math.round(billsIssued),
    errors,
  };
}

export function normalizeServiceRecord(record) {
  const notes = asText(pick(record, SERVICE_ALIASES.notes));
  const work = asText(pick(record, SERVICE_ALIASES.work)) || notes;
  const date = excelDateToISO(pick(record, SERVICE_ALIASES.date));
  const errors = [];
  if (!date) errors.push("Missing or unreadable service date");
  if (!asText(pick(record, SERVICE_ALIASES.name)) && !asText(pick(record, SERVICE_ALIASES.id))) {
    errors.push("Missing customer");
  }
  if (!work) errors.push("Missing work done");
  return {
    serviceDate: date,
    monthLabel: date ? monthLabel(date) : "",
    customerId: asText(pick(record, SERVICE_ALIASES.id)) || null,
    customerName: asText(pick(record, SERVICE_ALIASES.name)) || null,
    serviceType: asText(pick(record, SERVICE_ALIASES.type)) || null,
    technician: asText(pick(record, SERVICE_ALIASES.technician)),
    workDone: work,
    partsUsed: asText(pick(record, SERVICE_ALIASES.parts)),
    notes,
    nextServiceDate: excelDateToISO(pick(record, SERVICE_ALIASES.next)),
    errors,
  };
}

export function normalizeBillRecord(record) {
  const amount = asNumber(pick(record, BILL_ALIASES.amount));
  const statusText = asText(pick(record, BILL_ALIASES.status));
  const errors = [];
  if (!asText(pick(record, BILL_ALIASES.billNo))) errors.push("Missing bill number");
  if (amount == null) errors.push("Missing amount");
  if (!asText(pick(record, BILL_ALIASES.name)) && !asText(pick(record, BILL_ALIASES.id))) errors.push("Missing customer");
  let status = "Unpaid";
  if (/^paid$/i.test(statusText)) status = "Paid";
  else if (/^unpaid$/i.test(statusText) || !statusText) status = "Unpaid";
  else if (statusText) errors.push(`Unknown status “${statusText}”`);
  return {
    billNo: asText(pick(record, BILL_ALIASES.billNo)) || null,
    billDate: excelDateToISO(pick(record, BILL_ALIASES.date)),
    customerId: asText(pick(record, BILL_ALIASES.id)) || null,
    customerName: asText(pick(record, BILL_ALIASES.name)) || null,
    periodCovered: asText(pick(record, BILL_ALIASES.period)),
    amount,
    status,
    errors,
  };
}

function annotateCustomers(db, rows) {
  return rows.map((row, index) => {
    const existing = row.id && customerIdTaken(db, row.id);
    let action = "insert";
    if (row.errors.length) action = "invalid";
    else if (existing) action = "update";
    return { ...row, index, action, selected: action !== "invalid" };
  });
}

function incomingMatch(incoming, row) {
  if (!incoming) return null;
  if (row.customerId && incoming.get(`id:${row.customerId.toLowerCase()}`)) return incoming.get(`id:${row.customerId.toLowerCase()}`);
  if (row.customerName && incoming.get(`name:${row.customerName.toLowerCase()}`)) return incoming.get(`name:${row.customerName.toLowerCase()}`);
  return null;
}

function annotateServices(db, rows, incoming) {
  return rows.map((row, index) => {
    const customer = row.customerId && customerIdTaken(db, row.customerId) ? getCustomer(db, row.customerId) : findCustomerByName(db, row.customerName);
    const pending = !customer ? incomingMatch(incoming, row) : null;
    const errors = [...row.errors];
    if (!customer && !pending && !errors.some((e) => e.includes("customer"))) {
      errors.push("Customer is not on file yet — import customers first");
    }
    const duplicate = customer
      ? db
          .prepare(
            `SELECT id FROM service_logs
             WHERE customer_id = ? AND service_date = ? AND work_done = ? AND notes = ? AND technician = ?`,
          )
          .get(customer.id, row.serviceDate, row.workDone, row.notes || "", row.technician || "")
      : null;
    let action = "insert";
    if (errors.length) action = "invalid";
    else if (duplicate) action = "duplicate";
    return {
      ...row,
      errors,
      index,
      action,
      selected: action === "insert",
      matchedCustomerId: customer?.id || pending?.id || row.customerId,
      matchedCustomerName: customer?.name || pending?.name || row.customerName,
    };
  });
}

function annotateBills(db, rows, incoming) {
  return rows.map((row, index) => {
    const customer = row.customerId && customerIdTaken(db, row.customerId) ? getCustomer(db, row.customerId) : findCustomerByName(db, row.customerName);
    const pending = !customer ? incomingMatch(incoming, row) : null;
    const errors = [...row.errors];
    if (!customer && !pending) errors.push("Customer is not on file yet — import customers first");
    const existing = row.billNo ? db.prepare("SELECT id FROM bills WHERE bill_no = ?").get(String(row.billNo)) : null;
    let action = "insert";
    if (errors.length) action = "invalid";
    else if (existing) action = "update";
    return {
      ...row,
      errors,
      index,
      action,
      selected: action !== "invalid",
      matchedCustomerId: customer?.id || pending?.id || null,
      matchedCustomerName: customer?.name || pending?.name || row.customerName,
    };
  });
}

function summarize(rows) {
  return rows.reduce(
    (acc, row) => {
      acc[row.action] = (acc[row.action] || 0) + 1;
      acc.total += 1;
      return acc;
    },
    { total: 0, insert: 0, update: 0, duplicate: 0, invalid: 0 },
  );
}

export function previewRecords(db, sheets) {
  const incoming = new Map();
  for (const sheet of sheets) {
    if (sheet.role !== "customers") continue;
    for (const row of sheet.records.map(normalizeCustomerRecord)) {
      if (row.errors.length) continue;
      if (row.id) incoming.set(`id:${row.id.toLowerCase()}`, row);
      if (row.name) incoming.set(`name:${row.name.toLowerCase()}`, row);
    }
  }
  const annotated = sheets.map((sheet) => {
    if (sheet.role === "customers") {
      const rows = annotateCustomers(db, sheet.records.map(normalizeCustomerRecord));
      return { name: sheet.name, role: sheet.role, rows, summary: summarize(rows) };
    }
    if (sheet.role === "services") {
      const rows = annotateServices(db, sheet.records.map(normalizeServiceRecord), incoming);
      return { name: sheet.name, role: sheet.role, rows, summary: summarize(rows) };
    }
    if (sheet.role === "bills") {
      const rows = annotateBills(db, sheet.records.map(normalizeBillRecord), incoming);
      return { name: sheet.name, role: sheet.role, rows, summary: summarize(rows) };
    }
    return {
      name: sheet.name,
      role: "unknown",
      rows: [],
      summary: { total: sheet.records.length, insert: 0, update: 0, duplicate: 0, invalid: sheet.records.length },
      warning: "This sheet does not look like customers, a service log, or bills.",
    };
  });
  return { sheets: annotated };
}

export function previewWorkbook(db, buffer, filename = "workbook.xlsx") {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const sheets = workbook.SheetNames.map((name) => {
    const records = sheetMatrix(workbook.Sheets[name]);
    return { name, records, role: detectRole(name, records) };
  }).filter((sheet) => sheet.records.length || sheet.role !== "unknown");
  return { filename, source: "file", ...previewRecords(db, sheets) };
}

export function previewMatrix(db, matrix, { filename = "pasted.csv", target = "auto", sheetName = "Pasted" } = {}) {
  if (!matrix.length) throw new HttpError(400, "No rows found to import.");
  const headers = matrix[0].map((cell) => asText(cell));
  const records = [];
  for (const line of matrix.slice(1)) {
    if (!line.some((cell) => asText(cell))) continue;
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = line[index] ?? null;
    });
    records.push(record);
  }
  let role = target;
  if (role === "auto" || !role) role = detectRole(sheetName, records);
  if (role === "customers" || role === "services" || role === "bills") {
    /* ready */
  } else if (target === "customers" || target === "services" || target === "bills") role = target;
  return {
    filename,
    source: "paste",
    ...previewRecords(db, [{ name: sheetName, role, records }]),
  };
}

export function parseDelimited(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const first = source.split(/\r?\n/, 1)[0] || "";
  const tabs = (first.match(/\t/g) || []).length;
  const commas = (first.match(/,/g) || []).length;
  const delim = tabs > commas ? "\t" : ",";
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((line) => line.some((value) => String(value).trim() !== ""));
}

export function sheetsExportUrl(input) {
  const url = String(input || "").trim();
  if (!url) return null;
  if (/export\?/.test(url) && /docs\.google\.com/.test(url)) return url;
  const id = /spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(url);
  if (!id) return null;
  const gid = /[?&#]gid=(\d+)/.exec(url);
  const base = `https://docs.google.com/spreadsheets/d/${id[1]}/export?format=xlsx`;
  return gid ? `${base}&gid=${gid[1]}` : base;
}

export async function previewGoogleSheet(db, url) {
  const exportUrl = sheetsExportUrl(url);
  if (!exportUrl) throw new HttpError(400, "That does not look like a Google Sheets link.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(exportUrl, { signal: controller.signal, redirect: "follow" });
    if (!response.ok) {
      throw new HttpError(422, "Google Sheets did not return the file. Share the sheet as “Anyone with the link”, or paste the rows instead.");
    }
    const type = response.headers.get("content-type") || "";
    const buffer = Buffer.from(await response.arrayBuffer());
    if (type.includes("text/html") || buffer.slice(0, 20).toString("utf8").toLowerCase().includes("<!doctype html")) {
      throw new HttpError(422, "Google sent a sign-in page instead of the sheet. Share it as “Anyone with the link”, or paste the cells.");
    }
    if (type.includes("text/csv") || exportUrl.includes("format=csv")) {
      const matrix = parseDelimited(buffer.toString("utf8"));
      return previewMatrix(db, matrix, { filename: "google-sheet.csv", sheetName: "Google Sheet" });
    }
    return { ...previewWorkbook(db, buffer, "google-sheet.xlsx"), source: "google-sheets", exportUrl };
  } catch (error) {
    if (error.name === "AbortError") throw new HttpError(504, "The Google Sheets request timed out.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function customerPayload(row) {
  const payload = {
    id: row.id || undefined,
    name: row.name,
    phone: row.phone,
    address: row.address,
    serviceType: row.serviceType,
    equipmentModel: row.equipmentModel,
    billingPlan: row.billingPlan || (row.serviceType === "Pool" ? "8-Service" : "Monthly"),
    rate: row.rate ?? "",
    startDate: row.startDate || "",
    openingCount: row.openingCount ?? 0,
    status: row.status || "Active",
    notes: row.notes || "",
    nextBillDate: row.nextBillDate || "",
    nextServiceDate: row.nextServiceDate || "",
  };
  if (row.paymentPending != null) payload.paymentPending = Boolean(row.paymentPending);
  if (row.flaggedAmount != null) payload.flaggedAmount = row.flaggedAmount;
  return payload;
}

export function commitImport(db, body) {
  const sheets = body.sheets || [];
  const customerMode = body.customerMode === "insert_only" ? "insert_only" : "upsert";
  const logMode = body.logMode === "import_all" ? "import_all" : "skip_duplicates";
  const result = {
    customersInserted: 0,
    customersUpdated: 0,
    customersSkipped: 0,
    logsInserted: 0,
    logsSkipped: 0,
    billsInserted: 0,
    billsUpdated: 0,
    billsSkipped: 0,
    errors: [],
  };
  const ordered = [...sheets].sort((a, b) => rank(a.role) - rank(b.role));
  for (const sheet of ordered) {
    const rows = [];
    for (const row of sheet.rows || []) {
      if (row.action === "invalid") continue;
      if (row.selected === false) {
        if (sheet.role === "services") result.logsSkipped += 1;
        else if (sheet.role === "customers") result.customersSkipped += 1;
        else if (sheet.role === "bills") result.billsSkipped += 1;
        continue;
      }
      rows.push(row);
    }
    if (sheet.role === "customers") {
      for (const row of rows) {
        try {
          const exists = row.id && customerIdTaken(db, row.id);
          if (exists && customerMode === "insert_only") {
            result.customersSkipped += 1;
            continue;
          }
          if (!exists) {
            const created = createCustomer(db, customerPayload(row));
            if (row.serviceType === "Pool" && row.billsIssued != null) {
              setBilledUnits(db, created.id, row.billsIssued * (thresholdFor("8-Service") || 8));
            }
            result.customersInserted += 1;
          } else {
            updateCustomer(db, row.id, customerPayload(row));
            if (row.serviceType === "Pool" && row.billsIssued != null) {
              setBilledUnits(db, row.id, row.billsIssued * 8);
            }
            result.customersUpdated += 1;
          }
        } catch (error) {
          result.errors.push(`${row.id || row.name}: ${error.message}`);
        }
      }
    } else if (sheet.role === "services") {
      for (const row of rows) {
        try {
          if (row.action === "duplicate" && logMode === "skip_duplicates") {
            result.logsSkipped += 1;
            continue;
          }
          const customer = (row.matchedCustomerId && getCustomer(db, row.matchedCustomerId)) || findCustomerByName(db, row.customerName);
          if (!customer) {
            result.errors.push(`${row.customerName || "Service"}: customer not found`);
            continue;
          }
          if (logMode === "skip_duplicates") {
            const duplicate = db
              .prepare(
                `SELECT id FROM service_logs WHERE customer_id = ? AND service_date = ? AND work_done = ? AND notes = ? AND technician = ?`,
              )
              .get(customer.id, row.serviceDate, row.workDone, row.notes || "", row.technician || "");
            if (duplicate) {
              result.logsSkipped += 1;
              continue;
            }
          }
          createService(db, {
            customerId: customer.id,
            serviceDate: row.serviceDate,
            serviceType: row.serviceType || customer.service_type,
            technician: row.technician,
            workDone: row.workDone,
            partsUsed: row.partsUsed,
            notes: row.notes,
            nextServiceDate: row.nextServiceDate || null,
          });
          result.logsInserted += 1;
        } catch (error) {
          result.errors.push(`${row.customerName || "Service"} ${row.serviceDate || ""}: ${error.message}`);
        }
      }
    } else if (sheet.role === "bills") {
      for (const row of rows) {
        try {
          const customer = (row.matchedCustomerId && getCustomer(db, row.matchedCustomerId)) || findCustomerByName(db, row.customerName);
          if (!customer) {
            result.errors.push(`Bill ${row.billNo}: customer not found`);
            continue;
          }
          const existing = db.prepare("SELECT id FROM bills WHERE bill_no = ?").get(String(row.billNo));
          if (existing) {
            updateBill(db, existing.id, {
              billDate: row.billDate || "",
              periodCovered: row.periodCovered,
              amount: row.amount,
              status: row.status,
            });
            result.billsUpdated += 1;
          } else {
            createBill(db, {
              customerId: customer.id,
              billNo: row.billNo,
              billDate: row.billDate || "",
              periodCovered: row.periodCovered,
              amount: row.amount,
              status: row.status,
              coverCycle: false,
              clearFlag: false,
            });
            result.billsInserted += 1;
          }
        } catch (error) {
          result.errors.push(`Bill ${row.billNo || ""}: ${error.message}`);
        }
      }
    }
  }
  return result;
}

function rank(role) {
  if (role === "customers") return 0;
  if (role === "services") return 1;
  if (role === "bills") return 2;
  return 9;
}
