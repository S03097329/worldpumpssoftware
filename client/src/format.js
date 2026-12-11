const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthLabel(iso) {
  if (!iso) return "";
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function shortDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${SHORT[m - 1]} ${y}`;
}

export function longDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export function dayMonth(iso) {
  if (!iso) return { day: "—", month: "" };
  const [, m, d] = iso.split("-");
  return { day: String(Number(d)), month: SHORT[Number(m) - 1] };
}

export function addDays(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function addMonths(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, last));
  return dt.toISOString().slice(0, 10);
}

export function money(value) {
  if (value == null || value === "" || Number.isNaN(Number(value))) return "—";
  return `PKR ${new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(Number(value))}`;
}

export function planLabel(plan) {
  if (plan === "8-Service") return "Every 8 services";
  if (plan === "On Call") return "On call";
  return plan || "—";
}

export const COMPANY_NAME = "World Pumps Pool And Filter Service";

export function suggestNext(customer, fromDate) {
  if (!customer || !fromDate) return "";
  if (customer.service_type === "Pool" || customer.billing_plan === "8-Service") return addDays(fromDate, 7);
  const months = { Monthly: 1, Quarterly: 3, "Half-Yearly": 6, Annual: 12 }[customer.billing_plan];
  return months ? addMonths(fromDate, months) : "";
}

export function reasonText(reasons = []) {
  const labels = {
    unpaid: "Unpaid bill",
    cycle: "Billing cycle complete",
    flag: "Payment pending",
    bill_date: "Bill month reached",
  };
  return reasons.map((reason) => labels[reason] || reason);
}
