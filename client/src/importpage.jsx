import { useState } from "react";
import { api, download } from "./api.js";

const TARGETS = [
  ["auto", "Detect from headers"],
  ["customers", "Customers"],
  ["services", "Service log"],
  ["bills", "Bills"],
];

export function ImportPage({ onImported }) {
  const [hot, setHot] = useState(false);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [url, setUrl] = useState("");
  const [paste, setPaste] = useState("");
  const [target, setTarget] = useState("auto");
  const [customerMode, setCustomerMode] = useState("upsert");
  const [logMode, setLogMode] = useState("skip_duplicates");
  const [activeSheet, setActiveSheet] = useState(0);

  async function sendPreview(runner) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const data = await runner();
      setPreview(data);
      setActiveSheet(0);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function onFile(file) {
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    body.append("target", target);
    sendPreview(() => api("/api/import/preview", { method: "POST", form: body }));
  }

  function toggleRow(sheetIndex, rowIndex) {
    setPreview((current) => {
      const sheets = current.sheets.map((sheet, index) => {
        if (index !== sheetIndex) return sheet;
        const rows = sheet.rows.map((row) => row.index === rowIndex ? { ...row, selected: !row.selected } : row);
        return { ...sheet, rows };
      });
      return { ...current, sheets };
    });
  }

  async function commit() {
    setBusy(true);
    setError("");
    try {
      const payload = await api("/api/import/commit", {
        method: "POST",
        body: { sheets: preview.sheets, customerMode, logMode },
      });
      setResult(payload);
      onImported(payload);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const sheet = preview?.sheets?.[activeSheet];

  return (
    <div>
      <header className="page-head">
        <div>
          <h1>Import & export</h1>
          <p className="lede">Bring in the World Pumps workbooks, a CSV, a shared Google Sheet, or pasted rows. Existing customer IDs can be updated instead of duplicated.</p>
        </div>
        <div className="actions">
          <button className="btn primary" type="button" onClick={() => download("/api/export/workbook.xlsx", "World-Pumps-Pool-And-Filter-Service.xlsx")}>Export Excel</button>
          <button className="btn" type="button" onClick={() => download("/api/export/customers.csv", "world-pumps-customers.csv")}>Customers CSV</button>
          <button className="btn" type="button" onClick={() => download("/api/export/services.csv", "world-pumps-services.csv")}>Service log CSV</button>
          <button className="btn" type="button" onClick={() => download("/api/export/bills.csv", "world-pumps-bills.csv")}>Bills CSV</button>
        </div>
      </header>
      <div className="import-grid">
        <section
          className={`drop ${hot ? "hot" : ""}`}
          onDragOver={(event) => { event.preventDefault(); setHot(true); }}
          onDragLeave={() => setHot(false)}
          onDrop={(event) => { event.preventDefault(); setHot(false); onFile(event.dataTransfer.files?.[0]); }}
        >
          <h2>Excel or CSV</h2>
          <p className="lede">Drop a .xlsx, .xls, or .csv file. Multi-tab workbooks with Customers, Service Log, and Bills are read together.</p>
          <p style={{ margin: "12px 0" }}><input aria-label="Upload spreadsheet" type="file" accept=".xlsx,.xls,.csv,text/csv" onChange={(event) => onFile(event.target.files?.[0])} /></p>
          <p className="muted">Compatible with World Pumps Filter Services and the Pool Maintenance Service Tracker.</p>
        </section>
        <section className="panel" style={{ padding: 18 }}>
          <h2>Google Sheets</h2>
          <p className="lede">Paste a shared sheet link. It is converted to the Google export URL. The sheet must be visible to anyone with the link.</p>
          <div className="form">
            <input aria-label="Google Sheets URL" placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(event) => setUrl(event.target.value)} />
            <button className="btn" type="button" disabled={busy || !url.trim()} onClick={() => sendPreview(() => api("/api/import/preview", { method: "POST", body: { url } }))}>Fetch sheet</button>
          </div>
          <h3 style={{ marginTop: 16 }}>Or paste rows</h3>
          <div className="form">
            <textarea rows="3" aria-label="Pasted spreadsheet rows" placeholder={"Customer ID,Customer Name,Phone,Address,Service Type,Billing Plan,Rate\nFS-116,New Client,03001234567,12-A DHA,Filter,Monthly,4000"} value={paste} onChange={(event) => setPaste(event.target.value)} />
            <select aria-label="Paste target" value={target} onChange={(event) => setTarget(event.target.value)}>
              {TARGETS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button className="btn" type="button" disabled={busy || !paste.trim()} onClick={() => sendPreview(() => api("/api/import/preview", { method: "POST", body: { paste, target } }))}>Preview pasted rows</button>
          </div>
        </section>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {result ? (
        <p className="note" data-testid="import-result">
          Imported {result.customersInserted} new customers, updated {result.customersUpdated}, skipped {result.logsSkipped} duplicate visits, added {result.logsInserted} visits, bills added {result.billsInserted}, bills updated {result.billsUpdated}.
          {result.errors?.length ? ` ${result.errors.length} row errors.` : ""}
        </p>
      ) : null}
      {preview ? (
        <section className="panel preview-card" data-testid="import-summary">
          <div className="panel-head">
            <div>
              <h2>{preview.filename || "Preview"}</h2>
              <p>Review the rows, then commit. Uncheck anything that should stay out.</p>
            </div>
          </div>
          <div style={{ padding: "0 16px 16px" }}>
            <div className="chips">
              {preview.sheets.map((item, index) => (
                <button key={item.name} className={`chip ${index === activeSheet ? "active" : ""}`} type="button" onClick={() => setActiveSheet(index)}>
                  {item.name} · {item.summary?.total || 0}
                </button>
              ))}
            </div>
            {sheet ? (
              <>
                <div className="summary-line">
                  <span className="pill good">{sheet.summary.insert || 0} new</span>
                  <span className="pill ocean">{sheet.summary.update || 0} updates</span>
                  <span className="pill amber">{sheet.summary.duplicate || 0} duplicates</span>
                  <span className="pill rose">{sheet.summary.invalid || 0} invalid</span>
                </div>
                {sheet.warning ? <p className="banner">{sheet.warning}</p> : null}
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th></th>
                        <th>Action</th>
                        <th>ID / bill</th>
                        <th>Name</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(sheet.rows || []).slice(0, 12).map((row) => (
                        <tr key={`${sheet.name}-${row.index}`}>
                          <td><input type="checkbox" aria-label={`Select row ${row.index + 1}`} checked={Boolean(row.selected)} disabled={row.action === "invalid"} onChange={() => toggleRow(activeSheet, row.index)} /></td>
                          <td><span className={`pill ${row.action === "invalid" ? "rose" : row.action === "duplicate" ? "amber" : row.action === "update" ? "ocean" : "good"}`}>{row.action}</span></td>
                          <td>{row.id || row.billNo || row.matchedCustomerId || "—"}</td>
                          <td>{row.name || row.customerName || row.matchedCustomerName || "—"}</td>
                          <td>{row.errors?.length ? row.errors.join("; ") : row.billingPlan || row.workDone || row.periodCovered || row.address || row.serviceDate || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(sheet.rows || []).length > 12 ? <p className="fine">Showing 12 of {sheet.rows.length} rows. All checked rows are included when you import.</p> : null}
              </>
            ) : null}
            <div className="filters" style={{ marginTop: 12 }}>
              <select aria-label="Customer duplicate handling" value={customerMode} onChange={(event) => setCustomerMode(event.target.value)}>
                <option value="upsert">Update existing customer IDs and add new</option>
                <option value="insert_only">Add new customer IDs only</option>
              </select>
              <select aria-label="Service duplicate handling" value={logMode} onChange={(event) => setLogMode(event.target.value)}>
                <option value="skip_duplicates">Skip duplicate service logs</option>
                <option value="import_all">Import every selected service row</option>
              </select>
              <button className="btn primary" type="button" disabled={busy} onClick={commit}>{busy ? "Importing…" : "Import selected rows"}</button>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
