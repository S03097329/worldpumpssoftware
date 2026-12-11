import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.js";
import { openDatabase, seedIfEmpty } from "./db.js";
import { seedAdminFromEnv } from "./auth.js";

async function listen(app) {
  const server = await new Promise((resolve) => {
    const started = app.listen(0, "127.0.0.1", () => resolve(started));
  });
  return {
    server,
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function cookieHeader(response) {
  const rows = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return rows.map((row) => row.split(";")[0]).join("; ");
}

async function boot() {
  const db = openDatabase(":memory:");
  seedIfEmpty(db);
  const app = createApp(db);
  const http = await listen(app);
  return { db, ...http };
}

test("data endpoints reject anonymous requests", async () => {
  const ctx = await boot();
  try {
    const paths = ["/api/dashboard", "/api/customers", "/api/services", "/api/bills", "/api/meta", "/api/export/customers.csv", "/api/export/workbook.xlsx", "/api/auth/me", "/api/users"];
    for (const path of paths) {
      const response = await fetch(ctx.base + path);
      assert.equal(response.status, 401, path);
    }
    const preview = await fetch(`${ctx.base}/api/import/preview`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paste: "a,b\n1,2" }),
    });
    assert.equal(preview.status, 401);
    const health = await fetch(`${ctx.base}/api/health`);
    assert.equal(health.status, 200);
    const status = await fetch(`${ctx.base}/api/auth/status`);
    assert.equal((await status.json()).needsSetup, true);
  } finally {
    await ctx.close();
  }
});

test("setup, login, session, password change, staff accounts, and logout", async () => {
  const ctx = await boot();
  try {
    const setup = await fetch(`${ctx.base}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Owner", email: "owner@worldpumps.test", password: "pool-filter-1" }),
    });
    assert.equal(setup.status, 201);
    const setupCookie = cookieHeader(setup);
    assert.match(setupCookie, /wp_session=/);
    const setCookie = setup.headers.getSetCookie?.()[0] || "";
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    assert.doesNotMatch(setCookie, /Secure/i);
    const owner = await setup.json();
    assert.equal(owner.user.role, "admin");

    const again = await fetch(`${ctx.base}/api/auth/setup`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Other", email: "other@worldpumps.test", password: "pool-filter-1" }),
    });
    assert.equal(again.status, 409);

    const dash = await fetch(`${ctx.base}/api/dashboard`, { headers: { cookie: setupCookie } });
    assert.equal(dash.status, 200);
    assert.equal((await dash.json()).kpis.totalCustomers, 122);

    const bad = await fetch(`${ctx.base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@worldpumps.test", password: "wrong-password" }),
    });
    assert.equal(bad.status, 401);

    const login = await fetch(`${ctx.base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "Owner@WorldPumps.test", password: "pool-filter-1" }),
    });
    assert.equal(login.status, 200);
    const cookie = cookieHeader(login);

    const changed = await fetch(`${ctx.base}/api/auth/password`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ currentPassword: "pool-filter-1", newPassword: "new-pool-pass" }),
    });
    assert.equal(changed.status, 200);
    const nextCookie = cookieHeader(changed);
    const oldSession = await fetch(`${ctx.base}/api/auth/me`, { headers: { cookie } });
    assert.equal(oldSession.status, 401);
    const stillIn = await fetch(`${ctx.base}/api/dashboard`, { headers: { cookie: nextCookie } });
    assert.equal(stillIn.status, 200);

    const oldPassword = await fetch(`${ctx.base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "owner@worldpumps.test", password: "pool-filter-1" }),
    });
    assert.equal(oldPassword.status, 401);

    const added = await fetch(`${ctx.base}/api/users`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: nextCookie },
      body: JSON.stringify({ name: "Bilal", email: "bilal@worldpumps.test", password: "staff-pass-1", role: "staff" }),
    });
    assert.equal(added.status, 201);
    const staff = await added.json();

    const staffLogin = await fetch(`${ctx.base}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "bilal@worldpumps.test", password: "staff-pass-1" }),
    });
    const staffCookie = cookieHeader(staffLogin);
    const forbidden = await fetch(`${ctx.base}/api/users`, { headers: { cookie: staffCookie } });
    assert.equal(forbidden.status, 403);
    const staffDash = await fetch(`${ctx.base}/api/customers`, { headers: { cookie: staffCookie } });
    assert.equal(staffDash.status, 200);

    const selfDelete = await fetch(`${ctx.base}/api/users/${owner.user.id}`, { method: "DELETE", headers: { cookie: nextCookie } });
    assert.equal(selfDelete.status, 400);
    const removed = await fetch(`${ctx.base}/api/users/${staff.user.id}`, { method: "DELETE", headers: { cookie: nextCookie } });
    assert.equal(removed.status, 200);
    const staffGone = await fetch(`${ctx.base}/api/dashboard`, { headers: { cookie: staffCookie } });
    assert.equal(staffGone.status, 401);

    const logout = await fetch(`${ctx.base}/api/auth/logout`, { method: "POST", headers: { cookie: nextCookie } });
    assert.equal(logout.status, 200);
    const after = await fetch(`${ctx.base}/api/dashboard`, { headers: { cookie: nextCookie } });
    assert.equal(after.status, 401);
  } finally {
    await ctx.close();
  }
});

test("ADMIN_EMAIL and ADMIN_PASSWORD seed one admin and never replace an existing account", async () => {
  const db = openDatabase(":memory:");
  process.env.ADMIN_EMAIL = "seeded@worldpumps.test";
  process.env.ADMIN_PASSWORD = "seed-pass-1";
  process.env.ADMIN_NAME = "Seeded Owner";
  try {
    const first = await seedAdminFromEnv(db);
    assert.equal(first.created, true);
    const second = await seedAdminFromEnv(db);
    assert.equal(second.created, false);
    const row = db.prepare("SELECT email, role FROM users").get();
    assert.equal(row.email, "seeded@worldpumps.test");
    assert.equal(row.role, "admin");
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_PASSWORD = "short";
    const fresh = openDatabase(":memory:");
    const skipped = await seedAdminFromEnv(fresh);
    assert.equal(skipped.created, false);
    assert.equal(Number(fresh.prepare("SELECT COUNT(*) AS n FROM users").get().n), 0);
  } finally {
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_NAME;
  }
});
