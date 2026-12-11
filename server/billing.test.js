import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createBill,
  createService,
  deleteService,
  getCustomer,
  getDashboard,
  markBillPaid,
  openDatabase,
  seedIfEmpty,
} from "./db.js";
import { commitImport, previewWorkbook } from "./import.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TODAY = "2026-12-11";

function fresh(seed = true) {
  const db = openDatabase(":memory:");
  if (seed) seedIfEmpty(db);
  return db;
}

test("seed matches the World Pumps workbooks", () => {
  const db = fresh();
  const dash = getDashboard(db, TODAY);
  assert.equal(dash.kpis.totalCustomers, 122);
  assert.equal(dash.kpis.poolCustomers, 7);
  assert.equal(dash.kpis.filterCustomers, 115);
  assert.equal(dash.kpis.servicesThisMonth, 11);
  assert.equal(dash.kpis.dueServices, 28);
  assert.equal(dash.kpis.overdueServices, 2);
  assert.equal(dash.kpis.pendingPaymentAccounts, 13);
  assert.equal(dash.kpis.pendingPaymentTotal, 86600);
  assert.equal(dash.kpis.pendingPaymentUnknown, 9);

  const ali = getCustomer(db, "C001");
  assert.equal(ali.progress.label, "3 / 8 Pool Services");
  assert.equal(ali.progress.status, "5 left");
  assert.equal(ali.total_services, 3);
  assert.equal(ali.next_service_date, "2026-12-08");
  assert.equal(ali.next_service_source, "estimated");

  const fahad = getCustomer(db, "C003");
  assert.equal(fahad.progress.label, "7 / 8 Pool Services");
  assert.equal(fahad.unpaid_total, 12000);

  const due = getCustomer(db, "C007");
  assert.equal(due.progress.label, "8 / 8 Pool Services");
  assert.equal(due.progress.status, "Bill due");
  assert.equal(due.unbilled_cycles, 1);

  const saad = getCustomer(db, "C002");
  assert.equal(saad.total_services, 12);
  assert.equal(saad.services_since_bill, 4);
  assert.equal(saad.progress.label, "4 / 8 Pool Services");

  const pending = getCustomer(db, "FS-002");
  assert.equal(pending.payment_pending, 1);
  assert.equal(pending.progress.label, "0 / 12 Annual Filter");

  const monthly = getCustomer(db, "FS-075");
  assert.equal(monthly.rate, 4000);
  assert.equal(monthly.progress.label, "0 / 1 Monthly Filter");

  const irfan = getCustomer(db, "FS-111");
  assert.equal(irfan.flagged_amount, 19600);
  assert.equal(getCustomer(db, "FS-115").status, "Service Only");
  assert.equal(getCustomer(db, "FS-057").progress.label, "0 / 3 Quarterly Filter");
  assert.equal(getCustomer(db, "FS-058").progress.label, "0 / 6 Half-Yearly Filter");

  const saadPay = dash.paymentReminders.find((row) => row.customerId === "C002");
  assert.equal(saadPay.amount, 43000);
  assert.ok(saadPay.reasons.includes("unpaid"));
  const overdue = dash.serviceReminders.filter((row) => row.daysUntil < 0).map((row) => row.customerId);
  assert.deepEqual(overdue, ["C001", "C002"]);
});

test("logging the 8th pool service opens a bill and marking it paid closes the reminder", () => {
  const db = fresh();
  const created = createService(db, {
    customerId: "C003",
    serviceDate: "2026-12-11",
    technician: "Shahzaib",
    workDone: "Weekly clean, vacuum, and chemical balance",
    partsUsed: "Chlorine tablets",
    notes: "Gate code confirmed",
    nextServiceDate: "2026-12-18",
  });
  assert.equal(created.service.month_label, "December 2026");
  assert.equal(created.customer.progress.label, "8 / 8 Pool Services");
  assert.equal(created.customer.unbilled_cycles, 1);
  assert.equal(created.customer.total_services, 16);

  let dash = getDashboard(db, TODAY);
  assert.equal(dash.kpis.servicesThisMonth, 12);
  const row = dash.paymentReminders.find((item) => item.customerId === "C003");
  assert.ok(row.reasons.includes("cycle"));
  assert.ok(row.reasons.includes("unpaid"));

  const bill = createBill(db, {
    customerId: "C003",
    amount: 12000,
    periodCovered: "9-16",
    coverCycle: true,
    clearFlag: true,
    billDate: "2026-12-11",
  });
  assert.equal(bill.status, "Unpaid");
  assert.equal(getCustomer(db, "C003").progress.label, "0 / 8 Pool Services");
  assert.equal(getCustomer(db, "C003").unbilled_cycles, 0);

  markBillPaid(db, bill.id, true);
  dash = getDashboard(db, TODAY);
  const after = dash.paymentReminders.find((item) => item.customerId === "C003");
  assert.ok(after, "the earlier unpaid bill is still open");
  assert.deepEqual(after.reasons, ["unpaid"]);
  assert.equal(after.amount, 12000);
});

test("deleting an unbilled visit rewinds the pool cycle", () => {
  const db = fresh();
  const created = createService(db, {
    customerId: "C003",
    serviceDate: "2026-12-11",
    technician: "Shahzaib",
    workDone: "Weekly clean",
  });
  assert.equal(created.customer.progress.label, "8 / 8 Pool Services");
  deleteService(db, created.service.id);
  assert.equal(getCustomer(db, "C003").progress.label, "7 / 8 Pool Services");
  assert.equal(getCustomer(db, "C003").total_services, 15);
});

test("opening counts stay billed when another pool visit is logged", () => {
  const db = fresh();
  const created = createService(db, {
    customerId: "C002",
    serviceDate: "2026-12-11",
    technician: "Imran",
    workDone: "Skim and dose",
  });
  assert.equal(created.customer.total_services, 13);
  assert.equal(created.customer.services_since_bill, 5);
  assert.equal(created.customer.unbilled_cycles, 0);
  assert.equal(created.customer.progress.label, "5 / 8 Pool Services");
});

test("filter thresholds: monthly, quarterly, annual, on call, and service-only", () => {
  const db = fresh();
  const monthly = createService(db, {
    customerId: "FS-006",
    serviceDate: "2026-12-11",
    technician: "Bilal",
    workDone: "Monthly sand filter backwash",
  });
  assert.equal(monthly.service.month_label, "December 2026");
  assert.equal(monthly.customer.progress.label, "1 / 1 Monthly Filter");
  assert.equal(monthly.customer.unbilled_cycles, 1);

  for (let i = 0; i < 3; i += 1) {
    createService(db, {
      customerId: "FS-057",
      serviceDate: `2026-12-${String(i + 1).padStart(2, "0")}`,
      workDone: `Quarterly visit ${i + 1}`,
      technician: "Bilal",
    });
  }
  assert.equal(getCustomer(db, "FS-057").progress.label, "3 / 3 Quarterly Filter");

  for (let i = 0; i < 12; i += 1) {
    createService(db, {
      customerId: "FS-001",
      serviceDate: `2026-01-${String(i + 1).padStart(2, "0")}`,
      workDone: `Annual cycle visit ${i + 1}`,
      technician: "Bilal",
    });
  }
  const annual = getCustomer(db, "FS-001");
  assert.equal(annual.progress.label, "12 / 12 Annual Filter");
  assert.equal(annual.unbilled_cycles, 1);
  assert.equal(annual.next_bill_date, "2027-09-01");

  createService(db, {
    customerId: "FS-076",
    serviceDate: "2026-12-11",
    workDone: "On-call softener service",
    technician: "Bilal",
  });
  assert.equal(getCustomer(db, "FS-076").unbilled_cycles, 1);
  assert.ok(getDashboard(db, TODAY).paymentReminders.some((row) => row.customerId === "FS-076"));

  createService(db, {
    customerId: "FS-115",
    serviceDate: "2026-12-11",
    workDone: "Masjid service call",
    technician: "Bilal",
  });
  assert.equal(getCustomer(db, "FS-115").unbilled_cycles, 0);
  assert.equal(getDashboard(db, TODAY).paymentReminders.some((row) => row.customerId === "FS-115"), false);
});

test("completed pool cycle can be billed from the reminder and then paid", () => {
  const db = fresh();
  const before = getDashboard(db, TODAY).paymentReminders.find((row) => row.customerId === "C007");
  assert.equal(before.draftBill.period, "1-8");
  assert.equal(before.draftBill.amount, 12000);
  const bill = createBill(db, { ...before.draftBill, billDate: TODAY });
  assert.equal(bill.period_covered, "1-8");
  assert.equal(bill.amount, 12000);
  assert.equal(getCustomer(db, "C007").progress.label, "0 / 8 Pool Services");
  markBillPaid(db, bill.id);
  const after = getDashboard(db, TODAY).paymentReminders.find((row) => row.customerId === "C007");
  assert.equal(after, undefined);
});

test("both workbooks import onto an empty database and a second pass does not duplicate", () => {
  const db = fresh(false);
  const pool = previewWorkbook(db, fs.readFileSync(path.join(root, "sample-data/Pool_Maintenance_Service_Tracker.xlsx")));
  const filter = previewWorkbook(db, fs.readFileSync(path.join(root, "sample-data/World_Pumps_Filter_Services.xlsx")));
  const poolCustomers = pool.sheets.find((sheet) => sheet.role === "customers");
  const poolLogs = pool.sheets.find((sheet) => sheet.role === "services");
  const poolBills = pool.sheets.find((sheet) => sheet.role === "bills");
  assert.equal(poolCustomers.summary.insert, 7);
  assert.equal(poolLogs.summary.insert, 35);
  assert.equal(poolBills.summary.insert, 3);
  assert.equal(filter.sheets.find((sheet) => sheet.role === "customers").summary.insert, 115);

  commitImport(db, { sheets: pool.sheets });
  commitImport(db, { sheets: filter.sheets });
  const dash = getDashboard(db, TODAY);
  assert.equal(dash.kpis.totalCustomers, 122);
  assert.equal(dash.kpis.servicesThisMonth, 11);
  assert.equal(dash.kpis.pendingPaymentAccounts, 13);
  assert.equal(dash.kpis.pendingPaymentTotal, 86600);
  assert.equal(getCustomer(db, "C003").progress.label, "7 / 8 Pool Services");
  assert.equal(getCustomer(db, "C007").progress.status, "Bill due");
  assert.equal(getCustomer(db, "FS-111").flagged_amount, 19600);
  assert.equal(getCustomer(db, "C001").next_service_date, "2026-12-08");

  const again = previewWorkbook(db, fs.readFileSync(path.join(root, "sample-data/Pool_Maintenance_Service_Tracker.xlsx")));
  const second = commitImport(db, { sheets: again.sheets });
  assert.equal(second.customersInserted, 0);
  assert.equal(second.customersUpdated, 7);
  assert.equal(second.logsInserted, 0);
  assert.equal(second.logsSkipped, 35);
  assert.equal(second.billsInserted, 0);
  assert.equal(getDashboard(db, TODAY).kpis.totalCustomers, 122);
  assert.equal(getDashboard(db, TODAY).kpis.servicesThisMonth, 11);
});
