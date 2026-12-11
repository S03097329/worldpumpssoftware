export const COMPANY = {
  name: "World Pumps Pool And Filter Service",
  short: "World Pumps",
  line: "Pool maintenance · Water filters & softeners",
  city: "Lahore, Pakistan",
};

export const PLANS = ["8-Service", "Monthly", "Quarterly", "Half-Yearly", "Annual", "On Call"];

export const PLAN_THRESHOLD = {
  "8-Service": 8,
  Monthly: 1,
  Quarterly: 3,
  "Half-Yearly": 6,
  Annual: 12,
  "On Call": 1,
};

export const PLAN_MONTHS = {
  Monthly: 1,
  Quarterly: 3,
  "Half-Yearly": 6,
  Annual: 12,
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function todayISO(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function isISODate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function monthLabel(iso) {
  if (!iso) return "";
  const [y, m] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function monthParts(iso) {
  const [y, m] = iso.split("-").map(Number);
  return { year: y, month: m, label: `${MONTHS[m - 1]} ${y}` };
}

export function shortDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

export function longDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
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

export function diffDays(fromISO, toISO) {
  const [fy, fm, fd] = fromISO.split("-").map(Number);
  const [ty, tm, td] = toISO.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

export function thresholdFor(plan) {
  return PLAN_THRESHOLD[plan] ?? null;
}

export function areaGroup(address) {
  const a = (address || "").toLowerCase();
  const rules = [
    ["model town", "Model Town"],
    ["gulberg", "Gulberg"],
    ["johar", "Johar Town"],
    ["askari", "Askari"],
    ["bedian", "Bedian"],
    ["tech society", "Tech Society"],
    ["gosha", "Tech Society"],
    ["sui gas", "Sui Gas"],
    ["garden town", "Garden Town"],
    ["guldasht", "Guldasht"],
    ["lda", "LDA Society"],
    ["sialkot", "Sialkot"],
    ["zaman park", "Zaman Park"],
    ["general colony", "General Colony"],
    ["madresa", "Madresa"],
    ["masjid", "Masjid"],
    ["ferozepur", "Ferozepur Road"],
    ["tufail", "Tufail Road"],
    ["jhelum", "Jhelum Block"],
    ["dada pota", "Dada Pota"],
    ["walton", "Walton"],
    ["cantt", "Cantt"],
    ["eme", "EME"],
    ["indus", "Indus"],
    ["fcc", "FCC"],
    ["dha", "DHA"],
    ["phase", "DHA"],
  ];
  for (const [needle, label] of rules) {
    if (a.includes(needle)) return label;
  }
  return address ? "Other" : "Other";
}

export function parseFlaggedAmount(notes) {
  const match = /Rs\.?\s*([\d,]+)/i.exec(notes || "");
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function progressNoun(plan) {
  switch (plan) {
    case "8-Service":
      return "Pool Services";
    case "Monthly":
      return "Monthly Filter";
    case "Quarterly":
      return "Quarterly Filter";
    case "Half-Yearly":
      return "Half-Yearly Filter";
    case "Annual":
      return "Annual Filter";
    case "On Call":
      return "On Call";
    default:
      return "Services";
  }
}

export function cycleProgress(customer) {
  const plan = customer.billing_plan;
  const cycles = customer.unbilled_cycles || 0;
  const since = customer.services_since_bill || 0;
  if (!customer.billable) {
    return {
      current: since,
      total: null,
      complete: false,
      cyclesDue: 0,
      left: null,
      label: "Service only",
      status: "Service only",
    };
  }
  if (plan === "On Call") {
    return {
      current: cycles,
      total: null,
      complete: cycles > 0,
      cyclesDue: cycles,
      left: null,
      label: cycles ? `${cycles} unbilled visit${cycles === 1 ? "" : "s"}` : "On call",
      status: cycles ? "Bill due" : "On call",
    };
  }
  const total = thresholdFor(plan);
  const complete = cycles > 0 && since === 0;
  const current = complete ? total : since;
  const left = complete ? 0 : Math.max(0, total - since);
  let status = `${left} left`;
  if (cycles > 0) status = "Bill due";
  return {
    current,
    total,
    complete,
    cyclesDue: cycles,
    left,
    label: `${current} / ${total} ${progressNoun(plan)}`,
    status,
  };
}

export function suggestNextServiceDate(customer, fromDate) {
  if (!fromDate) return null;
  if (customer.service_type === "Pool" || customer.billing_plan === "8-Service") {
    return addDays(fromDate, customer.visit_interval_days || 7);
  }
  const months = PLAN_MONTHS[customer.billing_plan];
  if (months) return addMonths(fromDate, months);
  return null;
}

export function suggestPeriod(customer) {
  const plan = customer.billing_plan;
  const threshold = thresholdFor(plan);
  if (customer.service_type === "Pool" || plan === "8-Service") {
    const start = (customer.billed_service_units || 0) + 1;
    const end = start + (threshold || 8) - 1;
    return `${start}-${end}`;
  }
  if (plan === "Monthly") {
    const iso = customer.last_visit_date || customer.next_bill_date;
    return iso ? monthLabel(iso) : "Monthly filter service";
  }
  if (plan === "Annual") {
    return customer.next_bill_date ? `Annual · ${monthLabel(customer.next_bill_date)}` : "12 filter services";
  }
  if (plan === "Quarterly" || plan === "Half-Yearly") {
    return customer.next_bill_date ? `${plan} · ${monthLabel(customer.next_bill_date)}` : `${plan} filter service`;
  }
  if (customer.last_visit_date) return `Service on ${longDate(customer.last_visit_date)}`;
  return "Outstanding balance";
}

export function duePhrase(days) {
  if (days < 0) {
    const n = Math.abs(days);
    return n === 1 ? "1 day overdue" : `${n} days overdue`;
  }
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days} days`;
}

export function reminderBucket(days, iso) {
  if (days < 0) return { key: "overdue", title: "Overdue" };
  if (days <= 7) return { key: "soon", title: "Due this week" };
  return { key: iso.slice(0, 7), title: monthLabel(iso) };
}

export function weekdayLong(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  return `${days[dt.getUTCDay()]}, ${d} ${MONTHS[m - 1]} ${y}`;
}
