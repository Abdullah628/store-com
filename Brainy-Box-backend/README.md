# BrainyBox — Backend

Multi-tenant Express + Mongoose API powering the BrainyBox portal.

---

## Initial setup

Three things to do on a fresh server. Two are commands you may already know; the third is a feature that runs automatically the first time the backend starts.

### 1. Generate `SECRETS_KEY` (one-time)

`SECRETS_KEY` is the AES-256 key used to encrypt every per-company credential (Woo / Pathao / WP) that lives in MongoDB. **Once data is encrypted with a key, that key must never change** — losing it means every credential in the DB becomes unrecoverable.

Generate a fresh 64-hex-char key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Put it in `backend/.env`:

```ini
# Server
PORT=4000
NODE_ENV=development
CORS_ORIGIN=http://localhost:5173
MOCK_MODE=false

# Mongo
MONGODB_URI=mongodb+srv://USER:PASS@CLUSTER.mongodb.net/brainybox?retryWrites=true&w=majority

# Auth
JWT_SECRET=<another fresh 64-char hex from the same command>
JWT_EXPIRY=7d

# AES-256 key for per-company credential encryption (never change this)
SECRETS_KEY=<the hex you just generated>

# Cache + inventory knobs (optional)
CACHE_TTL_SECONDS=300
LOW_STOCK_THRESHOLD=5
```

Per-company credentials (Woo, Pathao, WP) are entered through the UI and stored encrypted — they don't go in `.env` for routine multi-tenant use.

### 2. Run the two migration commands

```bash
# Bootstraps the legacy "BrainyBox" tenant from old single-tenant data + .env Woo/Pathao creds.
# Skip if you have a clean Mongo with no prior data.
npm run migrate:tenant

# Renames any legacy `role: 'admin'` users to `role: 'manager'`. Safe to run multiple times.
npm run migrate:roles
```

Both commands are **idempotent** — running them on an already-migrated DB is a no-op.

### 3. Start the backend — it asks for a master if none exists

```bash
npm install
npm run dev
```

If no master admin exists in the database yet, the backend prints an interactive prompt in the terminal:

```
────────────────────────────────────────────────
  No master admin found. Let's create one now.
────────────────────────────────────────────────
Master email: master@brainyboxbd.com
Master password (8+ chars): ********
Confirm password:           ********
Display name [Master Admin]: 
[seed] created master master@brainyboxbd.com
BrainyBox API listening on http://localhost:4000
```

After this, every subsequent boot skips the prompt. If you'd rather seed silently (e.g. CI / containers), set these in `.env`:

```ini
BB_MASTER_EMAIL=master@brainyboxbd.com
BB_MASTER_PASSWORD=<strong-password>
BB_MASTER_NAME=Master Admin
```

---

## After setup

Open the frontend at `http://localhost:5173`, log in as the master, then:

1. **Companies** → **+ New company** — fill name, slug, Woo URL + keys, Pathao keys, WP credentials → save
2. From the company row → **Users** → **+ Add owner** → create the company's owner account
3. Sign out, sign back in as that owner → set up purchases, finance, users, etc.

---

## Available scripts

| Command                    | What it does                                              |
| -------------------------- | --------------------------------------------------------- |
| `npm run dev`              | Start with nodemon (auto-restarts on file changes)        |
| `npm start`                | Start once, no watch                                      |
| `npm run migrate:tenant`   | Bootstrap the BrainyBox tenant (one-shot, idempotent)     |
| `npm run migrate:roles`    | Rename legacy `admin` role rows to `manager` (idempotent) |
| `npm run migrate:baseline` | Create baseline `CostLot` rows from `_wc_cog_cost` meta   |
| `npm run migrate:reset`    | Reset baseline cost-lot import flags                      |

---

## Environment reference

| Variable                                                | Required                  | Notes                                                                |
| ------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------- |
| `MONGODB_URI`                                           | yes                       | MongoDB Atlas or self-hosted connection string                       |
| `JWT_SECRET`                                            | yes                       | Random 64-char hex; rotate freely (forces re-login)                  |
| `SECRETS_KEY`                                           | yes                       | 64-hex-char AES-256 key. **Never change once data is encrypted.**    |
| `BB_MASTER_EMAIL` / `BB_MASTER_PASSWORD`                | only if non-interactive   | Skips the boot prompt and seeds the master silently                  |
| `PORT`                                                  | no (default 4000)         |                                                                      |
| `CORS_ORIGIN`                                           | no                        | Set to the frontend's exact origin in production                     |
| `MOCK_MODE`                                             | no                        | Set `true` to bypass live Woo/Pathao calls (returns synthetic data)  |
| `WOO_*`, `PATHAO_*`, `WP_*`                             | only for `migrate:tenant` | Read once by the legacy tenant migration; ignored at runtime         |
