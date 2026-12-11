import { useState } from "react";
import { api } from "./api.js";
import { Icon } from "./ui.jsx";

export function Login({ needsSetup, onSignedIn }) {
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function set(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (needsSetup && form.password !== form.confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = needsSetup
        ? await api("/api/auth/setup", { method: "POST", body: { name: form.name, email: form.email, password: form.password } })
        : await api("/api/auth/login", { method: "POST", body: { email: form.email, password: form.password } });
      onSignedIn(result.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={submit} data-testid={needsSetup ? "setup-form" : "login-form"}>
        <div className="auth-brand">
          <div className="brand-mark"><Icon name="drop" /></div>
          <div>
            <strong>World Pumps Pool And Filter Service</strong>
          </div>
        </div>
        <h1>{needsSetup ? "Create admin account" : "Sign in"}</h1>
        <p className="lede">
          {needsSetup
            ? "This desk has no accounts yet. Create the owner login once. The form closes as soon as that account exists."
            : "Sign in with your email and password to open the service desk."}
        </p>
        <div className="form">
          {needsSetup ? (
            <div className="field">
              <label htmlFor="auth-name">Your name</label>
              <input id="auth-name" required autoComplete="name" value={form.name} onChange={(event) => set("name", event.target.value)} />
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="auth-email">Email</label>
            <input id="auth-email" type="email" required autoComplete="username" value={form.email} onChange={(event) => set("email", event.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <input id="auth-password" type="password" required minLength="8" autoComplete={needsSetup ? "new-password" : "current-password"} value={form.password} onChange={(event) => set("password", event.target.value)} />
          </div>
          {needsSetup ? (
            <div className="field">
              <label htmlFor="auth-confirm">Confirm password</label>
              <input id="auth-confirm" type="password" required minLength="8" autoComplete="new-password" value={form.confirm} onChange={(event) => set("confirm", event.target.value)} />
            </div>
          ) : null}
          {error ? <p className="form-error">{error}</p> : null}
          <button className="btn primary" type="submit" disabled={busy}>{busy ? "Please wait…" : needsSetup ? "Create admin account" : "Sign in"}</button>
        </div>
      </form>
    </div>
  );
}
