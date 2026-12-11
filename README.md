# World Pumps Pool And Filter Service

Office desk for pool maintenance and water-filter customers. It keeps the customer book, service log, billing cycles, payment reminders, spreadsheet import, and printable invoices in one place.

The database is a SQLite file at `data/worldpumps.db`. The first launch loads the real World Pumps Filter Services book (115 filter accounts, `FS-001`–`FS-115`) and the Pool Maintenance Service Tracker (7 pool accounts, 35 visits, 3 bills). Later edits stay in that file across restarts.

## Run

```bash
npm install
npm test
npm run build
npm start
```

Open http://localhost:3000. The first visit asks you to create the admin account. After that, the desk is behind email and password sign-in.

`npm run dev:server` and `npm run dev:client` run the API and the Vite dev server separately. The dev server proxies `/api` to port 3000.

Requires Node.js 22 or newer (built-in SQLite).

## Accounts

Passwords are hashed with Node's `crypto.scrypt` and a random salt per user. The session cookie is HTTP-only and `SameSite=Lax`. It is marked `Secure` when `NODE_ENV` is `production` or the request arrived over HTTPS.

No password is stored in the source. To create the first admin on boot, set both:

```bash
ADMIN_EMAIL=owner@example.com
ADMIN_PASSWORD='a-long-password'
ADMIN_NAME='Owner name'   # optional
```

If those variables are absent and the database has no users, the login page shows a one-time Create admin account form. It disappears as soon as the first admin exists. Admins can change their password and add or remove staff from Account.

## Deploy

The Express server serves the built React app and the API on one port.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `DATA_DIR` | `./data` | Directory for the SQLite file |
| `DATABASE_PATH` | `$DATA_DIR/worldpumps.db` | Full path to the database, if you prefer not to use `DATA_DIR` |
| `TRUST_PROXY` | on in production | Set `1` so secure cookies work behind an HTTPS reverse proxy. Set `0` to disable |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | unset | Optional first admin, applied only when no users exist |

Mount a persistent volume on the data directory. Without it, customers and accounts disappear when the container is replaced.

```bash
docker build -t world-pumps .
docker run --rm -p 3000:3000 \
  -e ADMIN_EMAIL=owner@example.com \
  -e ADMIN_PASSWORD='a-long-password' \
  -v world-pumps-data:/data \
  world-pumps
```

Put the container behind HTTPS. In production the session cookie is `Secure`, so browsers will not keep the login on plain HTTP. `NODE_ENV=production` turns on `trust proxy`, which lets Express see HTTPS when the proxy sends `X-Forwarded-Proto`.

## Billing rules

- Pool accounts bill every **8 services**. Opening counts and services already covered by an issued bill are kept out of the current cycle. The screen shows progress such as `7 / 8 Pool Services`, and `8 / 8` once a cycle is complete and waiting for an invoice.
- Filter **Monthly** bills after **1** service, **Quarterly** after **3**, **Half-Yearly** after **6**, and **Annual** after **12**. Annual, quarterly, and half-yearly accounts also keep their next bill month from the workbook.
- **On call** filter accounts raise a payment reminder after each logged visit. The masjid card (`FS-115`) is service-only and is not billed.
- A `PAYMENT PENDING` flag, an unpaid bill, or a finished cycle stays on the dashboard until it is invoiced and marked paid.

Pool return visits that were not given a date in the tracker are estimated at 7 days after the last visit and labelled as estimated.

## Import

The Import page accepts `.xlsx`, `.xls`, and `.csv`, a shared Google Sheets link (converted to Google’s export URL), or pasted rows. Customer IDs that already exist can be updated instead of duplicated. Sample workbooks live in `sample-data/`.

Excel and CSV exports are on the same page.
