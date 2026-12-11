import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";
import XLSX from "xlsx";
import {
  authenticate,
  changePassword,
  clearSessionCookie,
  countUsers,
  createSession,
  createUser,
  deleteUser,
  destroySession,
  findUserById,
  listUsers,
  publicUser,
  readCookie,
  seedAdminFromEnv,
  SESSION_COOKIE,
  setSessionCookie,
  userFromToken,
} from "./auth.js";
import { HttpError, exportRows, getBill, getCustomerDetail, getDashboard, getMeta, listBills, listCustomers, listServices, markBillPaid, nextCustomerId, openDatabase, seedIfEmpty, createCustomer, updateCustomer, createService, updateService, deleteService, createBill, updateBill, deleteBill } from "./db.js";
import { commitImport, parseDelimited, previewGoogleSheet, previewMatrix, previewWorkbook } from "./import.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "client", "dist");

export function resolveDatabasePath(projectRoot = root) {
  if (process.env.DATABASE_PATH) return path.resolve(process.env.DATABASE_PATH);
  if (process.env.DB_PATH) return path.resolve(process.env.DB_PATH);
  const dir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(projectRoot, "data");
  return path.join(dir, "worldpumps.db");
}

function asyncRoute(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function trustProxyEnabled() {
  const flag = process.env.TRUST_PROXY;
  if (flag === "0" || flag === "false") return false;
  return flag === "1" || flag === "true" || process.env.NODE_ENV === "production";
}

export function createApp(db) {
  const app = express();
  if (trustProxyEnabled()) app.set("trust proxy", 1);
  app.use(express.json({ limit: "20mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function csvEscape(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function toCsv(rows) {
  if (!rows.length) return "\uFEFF";
  const headers = Object.keys(rows[0]);
  const lines = [headers.join(",")];
  for (const row of rows) lines.push(headers.map((header) => csvEscape(row[header])).join(","));
  return `\uFEFF${lines.join("\n")}\n`;
}

app.use(asyncRoute(async (req, res, next) => {
  if (!req.path.startsWith("/api/")) return next();
  const open = req.path === "/api/health"
    || req.path === "/api/auth/status"
    || (req.method === "POST" && (req.path === "/api/auth/login" || req.path === "/api/auth/setup" || req.path === "/api/auth/logout"));
  if (open) return next();
  const user = userFromToken(db, readCookie(req, SESSION_COOKIE));
  if (!user) return res.status(401).json({ error: "Unauthorized" });
  req.user = user;
  return next();
}));

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Only an admin can manage accounts." });
  return next();
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/auth/status", (req, res) => {
  const user = userFromToken(db, readCookie(req, SESSION_COOKIE));
  res.json({ needsSetup: countUsers(db) === 0, user: publicUser(user) });
});

app.post("/api/auth/setup", asyncRoute(async (req, res) => {
  if (countUsers(db) > 0) throw new HttpError(409, "An admin account already exists.");
  const user = await createUser(db, {
    name: req.body?.name,
    email: req.body?.email,
    password: req.body?.password,
    role: "admin",
  });
  const token = createSession(db, user.id);
  setSessionCookie(res, req, token);
  res.status(201).json({ user: publicUser(user) });
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const user = await authenticate(db, req.body?.email, req.body?.password);
  if (!user) throw new HttpError(401, "Email or password is incorrect.");
  const token = createSession(db, user.id);
  setSessionCookie(res, req, token);
  res.json({ user: publicUser(user) });
}));

app.post("/api/auth/logout", (req, res) => {
  destroySession(db, readCookie(req, SESSION_COOKIE));
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post("/api/auth/password", asyncRoute(async (req, res) => {
  const token = await changePassword(db, req.user, req.body?.currentPassword, req.body?.newPassword);
  setSessionCookie(res, req, token);
  res.json({ user: publicUser(findUserById(db, req.user.id)) });
}));

app.get("/api/users", requireAdmin, (_req, res) => {
  res.json({ users: listUsers(db) });
});

app.post("/api/users", requireAdmin, asyncRoute(async (req, res) => {
  const user = await createUser(db, {
    name: req.body?.name,
    email: req.body?.email,
    password: req.body?.password,
    role: req.body?.role === "admin" ? "admin" : "staff",
  });
  res.status(201).json({ user: publicUser(user) });
}));

app.delete("/api/users/:id", requireAdmin, (req, res) => {
  deleteUser(db, req.user, Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/meta", (_req, res) => {
  const meta = getMeta(db);
  const dash = getDashboard(db);
  res.json({ ...meta, kpis: dash.kpis, nextPoolId: nextCustomerId(db, "Pool"), nextFilterId: nextCustomerId(db, "Filter") });
});

app.get("/api/dashboard", (_req, res) => res.json(getDashboard(db)));

app.get("/api/customers", (req, res) => {
  res.json({
    customers: listCustomers(db, {
      q: req.query.q || "",
      serviceType: req.query.serviceType || "",
      plan: req.query.plan || "",
      area: req.query.area || "",
      status: req.query.status || "",
      payment: req.query.payment || "",
    }),
  });
});

app.get("/api/customers/:id", (req, res) => {
  const detail = getCustomerDetail(db, req.params.id);
  if (!detail) throw new HttpError(404, "Customer not found.");
  res.json(detail);
});

app.post("/api/customers", (req, res) => res.status(201).json(createCustomer(db, req.body || {})));
app.put("/api/customers/:id", (req, res) => res.json(updateCustomer(db, req.params.id, req.body || {})));

app.get("/api/services", (req, res) => {
  res.json({
    services: listServices(db, {
      q: req.query.q || "",
      customerId: req.query.customerId || "",
      serviceType: req.query.serviceType || "",
      technician: req.query.technician || "",
      year: req.query.year || "",
      month: req.query.month || "",
    }),
  });
});

app.post("/api/services", (req, res) => res.status(201).json(createService(db, req.body || {})));
app.put("/api/services/:id", (req, res) => res.json(updateService(db, Number(req.params.id), req.body || {})));
app.delete("/api/services/:id", (req, res) => res.json(deleteService(db, Number(req.params.id))));

app.get("/api/bills", (req, res) => {
  res.json({
    bills: listBills(db, {
      q: req.query.q || "",
      status: req.query.status || "",
      customerId: req.query.customerId || "",
    }),
  });
});

app.get("/api/bills/:id", (req, res) => {
  const bill = getBill(db, Number(req.params.id));
  if (!bill) throw new HttpError(404, "Bill not found.");
  res.json(bill);
});

app.post("/api/bills", (req, res) => res.status(201).json(createBill(db, req.body || {})));
app.put("/api/bills/:id", (req, res) => res.json(updateBill(db, Number(req.params.id), req.body || {})));
app.post("/api/bills/:id/paid", (req, res) => res.json(markBillPaid(db, Number(req.params.id), true)));
app.post("/api/bills/:id/unpaid", (req, res) => res.json(markBillPaid(db, Number(req.params.id), false)));
app.delete("/api/bills/:id", (req, res) => res.json(deleteBill(db, Number(req.params.id))));

app.post("/api/import/preview", (req, res, next) => {
  const type = req.headers["content-type"] || "";
  if (type.includes("multipart/form-data")) {
    upload.single("file")(req, res, (error) => {
      if (error) return next(error);
      try {
        if (!req.file) throw new HttpError(400, "Choose an Excel or CSV file.");
        const name = req.file.originalname || "upload";
        if (/\.csv$/i.test(name) || (req.file.mimetype || "").includes("csv")) {
          const matrix = parseDelimited(req.file.buffer.toString("utf8"));
          return res.json(previewMatrix(db, matrix, { filename: name, target: req.body?.target || "auto" }));
        }
        return res.json(previewWorkbook(db, req.file.buffer, name));
      } catch (err) {
        next(err);
      }
    });
    return;
  }
  const { url, paste, target } = req.body || {};
  Promise.resolve()
    .then(async () => {
      if (url) return previewGoogleSheet(db, url);
      if (paste) return previewMatrix(db, parseDelimited(paste), { filename: "pasted.csv", target: target || "auto" });
      throw new HttpError(400, "Provide a file, a Google Sheets link, or pasted rows.");
    })
    .then((payload) => res.json(payload))
    .catch(next);
});

app.post("/api/import/commit", (req, res) => {
  res.json(commitImport(db, req.body || {}));
});

app.get("/api/export/workbook.xlsx", (_req, res) => {
  const data = exportRows(db);
  const book = XLSX.utils.book_new();
  const fit = (rows) => {
    const sheet = XLSX.utils.json_to_sheet(rows);
    const keys = rows[0] ? Object.keys(rows[0]) : [];
    sheet["!cols"] = keys.map((key) => ({ wch: Math.min(40, Math.max(12, key.length + 2)) }));
    return sheet;
  };
  XLSX.utils.book_append_sheet(book, fit(data.customers), "Customers");
  XLSX.utils.book_append_sheet(book, fit(data.services), "Service Log");
  XLSX.utils.book_append_sheet(book, fit(data.bills), "Bills");
  const buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", "attachment; filename=World-Pumps-Pool-And-Filter-Service.xlsx");
  res.send(Buffer.from(buffer));
});

app.get("/api/export/:kind.csv", (req, res) => {
  const data = exportRows(db);
  const kind = req.params.kind;
  const rows = kind === "customers" ? data.customers : kind === "services" ? data.services : kind === "bills" ? data.bills : null;
  if (!rows) throw new HttpError(404, "Unknown export.");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename=world-pumps-${kind}.csv`);
  res.send(toCsv(rows));
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found." });
});

if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(dist, "index.html"));
  });
}

app.use((error, _req, res, _next) => {
  const status = error.status || (error.code === "LIMIT_FILE_SIZE" ? 413 : 500);
  if (status >= 500) console.error(error);
  res.status(status).json({ error: error.message || "Something went wrong." });
});

  return app;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  const db = openDatabase(resolveDatabasePath());
  const seeded = seedIfEmpty(db);
  seedAdminFromEnv(db).then(() => {
    const app = createApp(db);
    const port = Number(process.env.PORT || 3000);
    app.listen(port, "0.0.0.0", () => {
      const dash = getDashboard(db);
      const seedNote = seeded.seeded ? ` Seeded ${seeded.customers} customers, ${seeded.services} service logs, ${seeded.bills} bills.` : "";
      console.log(`World Pumps desk ready at http://localhost:${port} — ${dash.kpis.totalCustomers} customers.${seedNote}`);
    });
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
