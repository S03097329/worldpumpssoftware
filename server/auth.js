import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { HttpError } from "./db.js";

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = "wp_session";

let dummyHashPromise;

function dummyHash() {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(randomBytes(24).toString("hex"));
  return dummyHashPromise;
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, 64, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt}$${key.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nRaw, rRaw, pRaw, salt, hex] = parts;
  const N = Number(nRaw);
  const r = Number(rRaw);
  const p = Number(pRaw);
  if (!N || !r || !p || !salt || !hex) return false;
  const expected = Buffer.from(hex, "hex");
  const actual = await scryptAsync(password, salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

export function assertPassword(password) {
  const text = String(password || "");
  if (text.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  if (text.length > 200) throw new HttpError(400, "Password is too long.");
  return text;
}

export function assertEmail(value) {
  const email = normalizeEmail(value);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180) {
    throw new HttpError(400, "Enter a valid email address.");
  }
  return email;
}

export function publicUser(row) {
  if (!row) return null;
  return { id: Number(row.id), name: row.name, email: row.email, role: row.role, createdAt: row.created_at };
}

export function countUsers(db) {
  return Number(db.prepare("SELECT COUNT(*) AS n FROM users").get().n);
}

export function findUserByEmail(db, email) {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(normalizeEmail(email)) || null;
}

export function findUserById(db, id) {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) || null;
}

export async function createUser(db, { name, email, password, role }) {
  const cleanName = String(name || "").trim().slice(0, 80);
  if (!cleanName) throw new HttpError(400, "Name is required.");
  const cleanEmail = assertEmail(email);
  const cleanPassword = assertPassword(password);
  const cleanRole = role === "admin" ? "admin" : "staff";
  if (findUserByEmail(db, cleanEmail)) throw new HttpError(409, "That email is already registered.");
  const passwordHash = await hashPassword(cleanPassword);
  const createdAt = new Date().toISOString();
  db.prepare("INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)").run(
    cleanName,
    cleanEmail,
    passwordHash,
    cleanRole,
    createdAt,
  );
  return findUserByEmail(db, cleanEmail);
}

export async function seedAdminFromEnv(db) {
  const email = process.env.ADMIN_EMAIL?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!email && !password) return { created: false };
  if (!email || !password) {
    console.warn("Set both ADMIN_EMAIL and ADMIN_PASSWORD to seed the admin account. No account was created.");
    return { created: false };
  }
  if (countUsers(db) > 0) return { created: false };
  if (String(password).length < 8) {
    console.warn("ADMIN_PASSWORD must be at least 8 characters. No admin account was created.");
    return { created: false };
  }
  const name = String(process.env.ADMIN_NAME || "Admin").trim().slice(0, 80) || "Admin";
  await createUser(db, { name, email, password, role: "admin" });
  console.log(`Admin account created for ${normalizeEmail(email)}.`);
  return { created: true };
}

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

export function createSession(db, userId) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  db.prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").run(
    tokenHash(token),
    userId,
    now.toISOString(),
    new Date(now.getTime() + SESSION_MS).toISOString(),
  );
  return token;
}

export function userFromToken(db, token) {
  if (!token) return null;
  const now = new Date().toISOString();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  const row = db.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).get(tokenHash(token), now);
  return row || null;
}

export function destroySession(db, token) {
  if (!token) return;
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}

export function destroyUserSessions(db, userId) {
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
}

export function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

export function sessionCookieOptions(req) {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" || Boolean(req.secure),
    path: "/",
    maxAge: SESSION_MS,
  };
}

export function setSessionCookie(res, req, token) {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
}

export function clearSessionCookie(res, req) {
  const { maxAge, ...options } = sessionCookieOptions(req);
  res.clearCookie(SESSION_COOKIE, options);
}

export async function authenticate(db, email, password) {
  const user = findUserByEmail(db, email);
  const stored = user?.password_hash || await dummyHash();
  const match = await verifyPassword(String(password || ""), stored);
  if (!user || !match) return null;
  return user;
}

export function listUsers(db) {
  return db.prepare("SELECT id, name, email, role, created_at FROM users ORDER BY id").all().map(publicUser);
}

export function deleteUser(db, actor, userId) {
  const target = findUserById(db, userId);
  if (!target) throw new HttpError(404, "User not found.");
  if (Number(target.id) === Number(actor.id)) throw new HttpError(400, "You cannot remove your own account while signed in.");
  if (target.role === "admin") {
    const admins = Number(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get().n);
    if (admins <= 1) throw new HttpError(400, "The last admin account cannot be removed.");
  }
  db.prepare("DELETE FROM users WHERE id = ?").run(target.id);
}

export async function changePassword(db, user, currentPassword, nextPassword) {
  const cleanNext = assertPassword(nextPassword);
  const match = await verifyPassword(String(currentPassword || ""), user.password_hash);
  if (!match) throw new HttpError(400, "Current password is incorrect.");
  const passwordHash = await hashPassword(cleanNext);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, user.id);
  destroyUserSessions(db, user.id);
  return createSession(db, user.id);
}
