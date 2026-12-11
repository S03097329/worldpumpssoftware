import { useEffect, useState } from "react";
import { api } from "./api.js";

export function Account({ user, onUser, onSignOut }) {
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [staffForm, setStaffForm] = useState({ name: "", email: "", password: "", role: "staff" });
  const [users, setUsers] = useState([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  function loadUsers() {
    if (user.role !== "admin") return;
    api("/api/users").then((data) => setUsers(data.users)).catch((err) => setError(err.message));
  }

  useEffect(() => { loadUsers(); }, [user.id, user.role]);

  async function changePassword(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (passwordForm.newPassword !== passwordForm.confirm) {
      setError("New passwords do not match.");
      return;
    }
    setBusy("password");
    try {
      const result = await api("/api/auth/password", { method: "POST", body: { currentPassword: passwordForm.currentPassword, newPassword: passwordForm.newPassword } });
      onUser(result.user);
      setPasswordForm({ currentPassword: "", newPassword: "", confirm: "" });
      setMessage("Password updated. Other sessions for this account were signed out.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function addStaff(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy("staff");
    try {
      await api("/api/users", { method: "POST", body: staffForm });
      setStaffForm({ name: "", email: "", password: "", role: "staff" });
      setMessage("Account created.");
      loadUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }

  async function removeUser(account) {
    if (!window.confirm(`Remove ${account.email}? They will be signed out.`)) return;
    setError("");
    try {
      await api(`/api/users/${account.id}`, { method: "DELETE" });
      setMessage(`${account.email} removed.`);
      loadUsers();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Account</h1>
          <p className="lede">{user.name} · {user.email} · {user.role === "admin" ? "Admin" : "Staff"}</p>
        </div>
        <button className="btn" type="button" onClick={onSignOut}>Sign out</button>
      </header>
      {error ? <p className="banner">{error}</p> : null}
      {message ? <p className="note" style={{ marginBottom: 14 }}>{message}</p> : null}
      <div className="detail-grid">
        <section className="panel" style={{ padding: 18 }}>
          <h2>Change password</h2>
          <form className="form" onSubmit={changePassword}>
            <div className="field">
              <label htmlFor="current-password">Current password</label>
              <input id="current-password" type="password" required autoComplete="current-password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" required minLength="8" autoComplete="new-password" value={passwordForm.newPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="confirm-password">Confirm new password</label>
              <input id="confirm-password" type="password" required minLength="8" autoComplete="new-password" value={passwordForm.confirm} onChange={(event) => setPasswordForm((current) => ({ ...current, confirm: event.target.value }))} />
            </div>
            <button className="btn primary" type="submit" disabled={busy === "password"}>{busy === "password" ? "Saving…" : "Update password"}</button>
          </form>
        </section>
        {user.role === "admin" ? (
          <section className="panel" style={{ padding: 18 }}>
            <h2>Staff accounts</h2>
            <p className="lede">Add a person who can use the desk. Only admins can create or remove accounts.</p>
            <form className="form" onSubmit={addStaff}>
              <div className="field">
                <label htmlFor="staff-name">Name</label>
                <input id="staff-name" required value={staffForm.name} onChange={(event) => setStaffForm((current) => ({ ...current, name: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="staff-email">Email</label>
                <input id="staff-email" type="email" required value={staffForm.email} onChange={(event) => setStaffForm((current) => ({ ...current, email: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="staff-password">Password</label>
                <input id="staff-password" type="password" required minLength="8" autoComplete="new-password" value={staffForm.password} onChange={(event) => setStaffForm((current) => ({ ...current, password: event.target.value }))} />
              </div>
              <div className="field">
                <label htmlFor="staff-role">Role</label>
                <select id="staff-role" value={staffForm.role} onChange={(event) => setStaffForm((current) => ({ ...current, role: event.target.value }))}>
                  <option value="staff">Staff</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <button className="btn primary" type="submit" disabled={busy === "staff"}>{busy === "staff" ? "Adding…" : "Add account"}</button>
            </form>
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table>
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
                <tbody>
                  {users.map((account) => (
                    <tr key={account.id}>
                      <td>{account.name}</td>
                      <td>{account.email}</td>
                      <td>{account.role === "admin" ? "Admin" : "Staff"}</td>
                      <td>{account.id === user.id ? <span className="muted">Signed in</span> : <button className="btn ghost small" type="button" onClick={() => removeUser(account)}>Remove</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <section className="panel" style={{ padding: 18 }}>
            <h2>Access</h2>
            <p className="lede">You can record services, customers, and bills. An admin manages who else can sign in.</p>
          </section>
        )}
      </div>
    </div>
  );
}
