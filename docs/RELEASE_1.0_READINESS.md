# Release 1.0 Local RC: Readiness Verification & Pre-Production Signoff Audit

Status: **1.0 Local Release Candidate (Local Demo + Firebase Emulator Verified ONLY — NOT deployed to production)**.

All accounts, transactions, ledgers, tax labels (`taxStatus: 'not-configured'`), OTP codes, and statutory placeholders remain local development sample records.

## 1. Implemented Enterprise Scope (Releases 0.1 – 0.10 + 1.0 Local RC)

1. **0.1–0.2 Core Governance, Brand & Catalog (`src/domain.mjs`, `src/catalog.mjs`, `src/store.mjs`):** Multi-role time-bounded grants, SHA-256 session persistence, revoke-all sessions, royalty versioning & whole-centavo statements, centralized catalog, effective-dated immutable recipes/prices, branch-scoped stock ledger & reconciliation.
2. **0.3a, 0.3b & 0.3c POS, Offline Replay, Multi-Tender & Shifts (`src/catalog.mjs`, `src/offline.mjs`, `public/app.js`):** Terminal sign-in, open/held orders, Kitchen/Bar Display, multi-tender (`cash`, `ewallet`, `card`, `split`) balanced journals & refund reversals, cash drawer shifts & variance close, Loyverse-style payment/item breakdown reports, central/Finance exception resolution, daily close lock, HMAC-signed offline catalog snapshots, offline `localStorage` cash queue & local KDS, and idempotent out-of-order replay (`POST /api/pos/offline-sync`).
3. **0.4 Commissary & Compliance (`src/commissary.mjs`):** Central stock health, sourcing policies, integer replenishment preview, supply order release, branch waste evidence vs central ledger posting, local procurement validation, compliance cases.
4. **0.5 Logistics (`src/logistics.mjs`):** Fleet & route rates, dispatch manifests, branch-scoped GPS checkpoints, digital POD, branch receipt confirmation, delivery disputes, matched billing documents.
5. **0.6 Main Financials (`src/finance.mjs`):** Separate legal entity ledgers, COA (16 accounts incl. `4210` internal dividends), period locks, immutable reversals, manual income/expenses with maker-checker approval, petty cash & advance liquidation (single expense recognition), AP/AR & matched billing posting, controlled-entity consolidation with intercompany & internal dividend elimination.
6. **0.7 Main HR & RDV People (`src/hr.mjs`):** Independent `central` / `franchise-managed` (summary-only privacy) / `external` employer modes, directory (omitting `pinHash`), weekly schedules, camera attendance kiosk (`faceRecognitionDefault: false`) + scoped photo retrieval, rendered vs approved timesheets, whole-centavo payroll + Finance GL accrual, versioned KPI templates, self-only RDV People portal.
7. **0.8 Real Estate & Holdings (`src/realestate.mjs`, `src/holdings.mjs`):** Properties, maker-checker acquisitions, construction milestones & CAPEX `1500` claims with retention, intercompany/external leases (security deposits excluded from revenue), accrual invoices & collections without double revenue, maintenance OPEX `6100`, permits, Holdings 100% `logistics`/`realestate` confirmation, two-person branch operator mapping, shareholder cap (`<= 10000` bps), capital requests/loans, dividends without double income, non-GL valuations.
8. **0.9 Capital Management & RDV Capital (`src/capital.mjs`):** Investor registry, 100-row batch import, dual Holdings equity + Finance payment verification, immutable maker-checker report snapshots, compliance-gated bulletins (`isCommitment: false`), confidential 1-to-1 messaging, self-only investor portal.
9. **0.10 Customer Intelligence & RDV Rewards (`src/loyalty.mjs`):** Strict Marketing/Superadmin-only Customer Intelligence (`403` + `access.denied` across all other 13 roles), masked contact directory & audited exports, versioned loyalty rules, opt-out campaigns, rate-limited OTP (`govIdRequired: false`), single-use 5-min QR vouchers, concurrent redemption race guard (`409`), narrow zero-PII POS lookup/earn/reversal, zero-PII cross-branch Finance settlements.

## 2. Automated Readiness Gates (`tests/readiness.test.mjs`)

- **R1 — Full 16-Account RBAC & Audit Matrix:** Verified all 16 demo accounts across Customer Intelligence (Marketing & Superadmin only), Governance/Entities (`superadmin` only), and cross-module isolation (`holdings`, `investor`, `people`, `rewards`, `finance`, `hr`, `realestate`), plus `access.denied` audit entries.
- **R2 — Security Headers, Host/Origin Checks & Zero Secret Exposure:** Verified `Content-Security-Policy` (`default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, spoofed `Origin`/`Host` rejection (`403`), and zero `pinHash` or demo password leaks across serialized payloads.
- **R3 — Concurrency, Idempotency & Maker-Checker Enforcement:** Verified parallel duplicate POS `saleId` (`[200, 201]`), parallel duplicate QR redemption (`[201, 409]`), and self-approval rejection (`403`) on governance entity changes and Finance expenses.
- **R4 — Local Backup, Restore & Ledger Reconciliation Recovery:** Verified backing up `.local/state.json`, mutating live sales/GL entries, stopping the server, restoring backup `state.json`, restarting, and confirming exact restoration of daily order counts, `trialBalance.balanced === true`, and `balanceMatchesLedger === true`.
- **R5 — Cross-Module Firebase Auth/Firestore Emulator Verification:** Verified Auth sign-in, Finance trial balance, HR config, Customer Intelligence, and Catalog stock reconciliation against live loopback emulators (`127.0.0.1:8080`, `127.0.0.1:9099`, project `demo-rdv-enterprise`).

## 3. Local Demo Backup & Restore Procedure (`scripts/backup-local.mjs`, `scripts/restore-local.mjs`)

1. Stop the local server (`Ctrl+C` or terminate the running `node src/server.mjs` process) so no write is in flight.
2. Run `node scripts/backup-local.mjs` (or `npm run backup:local`) to generate a timestamped snapshot + `.sha256` checksum manifest in `.local/backups/`.
3. To restore: with the server stopped, run `node scripts/restore-local.mjs --backup <path/to/state-*.json>` (verifies SHA-256 checksum and schema before atomic replacement), then restart `node src/server.mjs` and verify `Main Financials > Trial Balance` (`Balanced`) and `Catalog & Stock > Reconciliation`.

## 3b. Cutover Preparation Pack (`src/compliance.mjs`, `firestore.indexes.json`, `docs/MIGRATION_PLAN.md`)

- **Configurable Tax & Statutory Rules (`Main Financials > Cutover & Compliance`):** Entity tax modes (`not-configured`, `vat-inclusive`, `non-vat-percentage`) and PH statutory payroll tables default to `not-configured` and require BIR/Legal signoff references plus two-person maker-checker approval before preview activation.
- **Firestore Indexes & Rules Verification:** `firestore.indexes.json` defines composite indexes for `sales`, `orders`, `tickets`, `shifts`, `glJournals`, `financeExpenses`, `punches`, and `pointsEvents`; `tests/cutover-pack.test.mjs` (`CP2`) verifies `firestore.rules` denies direct unauthenticated and Auth-emulator client reads/writes (`403`).
- **ERPNext & Loyverse Migration Blueprint & Offline Validator:** See `docs/MIGRATION_PLAN.md` and run `node scripts/dry-run-import.mjs` (`samples/migration/*`; zero live connections; validates integer centavos, stock units, and balanced opening Trial Balances).
- **KDS Lifecycle, Zero-PII Status Board & Audited CSV Exports (`src/export-utils.mjs`):** Supports `open -> in-progress -> prepared -> served` station tracking + `GET /api/tickets/metrics`, formula-injection-safe CSV exports (`GET /api/reports/export`, `GET /api/finance/export/trial-balance`, `GET /api/audit/export` with PII/secret redaction), and 25-request burst concurrency verification (`tests/operations.test.mjs`).

## 3c. Enterprise Completeness Pack (`src/brand.mjs`, `src/commissary.mjs`, `src/finance.mjs`, `src/server.mjs`)

- **Brand Governance & Royalty Settlements (`src/brand.mjs`):** Two-person maker-checker royalty revisions with exempt-branch opt-in (`includeExempt: true`), recipient confirmation gate before GL billing, and `central-agent` vs `direct` balanced GL postings (`4000` earned royalty vs `2200` agent remittance liability).
- **Commissary Preproduction Batches (`src/commissary.mjs`, `src/catalog.mjs`):** Preproduced finished SKUs (`productionMode: 'preproduced'`) consume BOM inputs once at batch completion (`POST /api/commissary/batches`) and deduct finished stock only at POS sale.
- **Cafe Floor, Checklists & GM Multi-Store Comparison (`src/catalog.mjs`):** Strictly GM/Superadmin-only multi-store ranking (`GET /api/cafe/gm-comparison`) plus branch-scoped Tables, Zero-PII Waitlist, and Opening/Food-Safety/Closing Checklists.
- **Finance Budgets, Bank Reconciliation & 30/60/90 Forecast (`src/finance.mjs`):** Monthly account Budgets vs GL Actual variance, 1-to-1 Bank Statement to GL cash-leg reconciliation, and indicative 30/60/90-day cash projection (`indicativeOnly: true, glPosted: false`).
- **Privileged Step-Up MFA (`src/server.mjs`):** Local challenge/verify endpoints (`/api/auth/step-up/request|verify`) with SHA-256 verification, 5-attempt lockout (`429`), and session `mfaVerifiedAt` tracking (`tests/completeness.test.mjs`).

## 3d. Enterprise Operations & Lifecycle Expansion Pack (`src/loyalty.mjs`, `src/hr.mjs`, `src/finance.mjs`, `src/catalog.mjs`)

- **RDV Rewards Digital Menu, Mobile Ordering & Support (`src/loyalty.mjs`):** Customer digital menu (`GET /api/rewards/menu`), pickup orders routed cleanly to Cafe Open Tickets (`POST/GET /api/rewards/orders`, stock & GL untouched until counter settlement), and customer support inquiries (`POST/GET /api/rewards/support`) resolved exclusively by Marketing/Superadmin (`POST /api/customer-intelligence/support/:id/resolve`).
- **Main HR Recruitment Pipeline & Workforce Analytics (`src/hr.mjs`):** Job postings, candidate stage tracking (`applied -> interview -> offer -> hired`), atomic hire creating hashed-PIN directory records without leaking `pinHash`, and integer workforce/KPI analytics (`GET /api/hr/analytics`).
- **Finance Fixed Assets & Recurring Expenses (`src/finance.mjs`):** Straight-line asset depreciation (`computeMonthlyDepreciation`, `Dr 6100 / Cr 1500` with duplicate-period lock) and idempotent monthly recurring expense templates (`POST /api/finance/recurring/:id/run`).
- **Cafe Menu Engineering & 7-Day Forecast (`src/catalog.mjs`):** Integer recipe costing, Star/Plowhorse/Puzzle/Dog quadrants, 7-day projected ingredient demand, and indicative staffing forecast (`GET /api/cafe/menu-engineering`, branch-scoped; `tests/lifecycle-pack.test.mjs`).

## 3e. Platform Infrastructure & Operations Pack (`src/outbox.mjs`, `src/attachments.mjs`, `src/openapi.mjs`)

- **Transactional Outbox & Failed-Job Reconciliation (`src/outbox.mjs`):** Domain commits emit `outbox` events inside the same atomic transaction across POS, Commissary, Logistics, Finance, HR, Capital, and Loyalty; Superadmin **Operations & Reliability** (`POST /api/ops/outbox/process`) processes bounded batches with `outboxDeliveries` consumer deduplication, 3-attempt dead-letter transition, requeue (`retry`), and manual `reconcile`.
- **Scoped Private Attachments Vault (`src/attachments.mjs`):** Magic-byte and SHA-256 verified local vault (`POST/GET /api/attachments`, `GET /api/attachments/:id/content`) enforcing strict branch, entity, owner, and Customer Intelligence (`Marketing`/`Superadmin` only) isolation.
- **OpenAPI 3.1 Contract (`src/openapi.mjs`, `docs/openapi.json`):** Checked-in OpenAPI `3.1.0` contract documenting 70 API paths (`GET /api/ops/openapi` for Superadmin; `tests/platform-ops.test.mjs`).

## 3f. Final UAT Readiness Pack (`src/catalog.mjs`, `src/readiness.mjs`, `scripts/verify-readiness.mjs`)

- **Structured POS Discounts & Breakdowns (`src/catalog.mjs`, `public/app.js`):** Supports `promo-pct`, `fixed`, and `senior-pwd-preview` (explicitly marked `not-configured-preview-only` while `taxStatus` remains `not configured`), balanced 3-line sales/refund journals (`4150 Discounts and allowances`), and `byCashier` + `byDiscount` tables in Daily Close & Journal.
- **Automated Diagnostics & 2-Person Signoff Gates (`src/readiness.mjs`, `Operations & Reliability > Readiness & Signoffs`):** Live `GET /api/ops/readiness` computes entity GL balance, stock ledger parity, outbox dead-letter count, and active tax/statutory maker-checker compliance alongside 6 required legal/business signoff gates (`POST /api/ops/signoffs/:gateId/submit` + 2nd-superadmin `verify`).
- **One-Command Static & Dry-Run Gate (`scripts/verify-readiness.mjs`, `npm run verify:readiness`):** Verifies strict CSP (0 inline `style=` attributes), Chromium RegExp `/v` HTML `pattern` compilation, `docs/openapi.json` contract sync, `firestore.rules` + `firestore.indexes.json` validity, `scripts/dry-run-import.mjs`, and PWA/staging blueprint artifacts (`tests/readiness-pack.test.mjs` `UAT1`–`UAT4`, `tests/option-a-pwa-print.test.mjs` `OA1`–`OA3`).

## 3g. Option A — Installable PWA Shell, Print-Ready Documents & Staging Blueprint (`public/*`, `Dockerfile`, `docs/STAGING_DEPLOY_RUNBOOK.md`)

- **PWA & Safe Offline Shell (`public/manifest.webmanifest`, `public/sw.js`, `public/icon.svg`):** Serves standalone PWA metadata and caches static shell files only while explicitly bypassing `/api/*` endpoints so authenticated payloads are never cached.
- **Thermal & A4 Print Engine (`public/style.css`, `public/app.js`):** Supports 58mm/80mm POS thermal receipts (`NOT AN OFFICIAL RECEIPT · TAX NOT CONFIGURED`), X-Read/Z-Read close reports, RDV People payslips, Brand royalty statements, and Capital investor report snapshots without any inline `style=` CSP violations.
- **Offline Staging Infrastructure (`Dockerfile`, `.dockerignore`, `firebase.staging.json.template`, `docs/STAGING_DEPLOY_RUNBOOK.md`):** Non-root Cloud Run container blueprint and Firebase Hosting `/api/**` rewrite template (local/un-deployed until explicit Staging project creation and cutover).

## 3h. Option B — Multi-Day Offline Tablet POS, 58mm Bluetooth ESC/POS & Android APK (`public/escpos.js`, `public/bt-printer.js`, `public/offline-db.js`, `mobile-pos-android/`)

- **Multi-Day Offline Sync & Tablet Logs (`src/offline.mjs`, `src/catalog.mjs`):** Issues 30-day signed catalog snapshots (`GET /api/pos/offline-snapshot`), persists chunked multi-day cash sales and discounts in IndexedDB (`public/offline-db.js`), flags >30-day stale authentic snapshots cleanly via `offline-stale-snapshot` exceptions instead of dropping paid sales, and syncs tablet print/network/drawer events via `POST/GET /api/pos/offline-logs`.
- **58mm Bluetooth ESC/POS Printing (`public/escpos.js`, `public/bt-printer.js`, `mobile-pos-android/android-plugin/RdvBluetoothPrinterPlugin.java`):** 32-column thermal byte encoder + Capacitor Bluetooth Classic SPP plugin (with Web Bluetooth & desktop simulator fallbacks) plus cold-start **Continue in Offline POS Mode** from cached tablet snapshots (`tests/option-b-offline-pos.test.mjs` `OB1`–`OB4`).
- **Tablet Server Configuration, CI APK Build & UAT Handoff (`public/api-config.js`, `mobile-pos-android/scripts/configure-android.mjs`, `.github/workflows/ci-and-apk.yml`, `docs/UAT_TEST_SCRIPTS.md`):** Adds configurable Staging/LAN API base URL + opt-in `RDV_ALLOWED_ORIGINS` for Capacitor `https://localhost`, automated Android plugin/manifest wiring + CI APK workflow, and an 8-script UAT acceptance booklet (`tests/android-ci-handoff.test.mjs` `AC1`–`AC3`).

## 4. Explicit Pre-Production Human, Business & Legal Signoff Checklist (REQUIRED Before Any Go-Live)

Do **NOT** treat this local release candidate as legally compliant or ready for live customer/financial traffic until every item below receives written human signoff:

- [ ] **Corporate Legal Entities & Ownership:** Confirm exact SEC-registered names, TINs, equity splits, Principal vs Holdings royalty schedules, and verified branch operator agreements (`Principal`, `Commissary`, and unconfirmed branches).
- [ ] **Tax & BIR Compliance:** Configure real Philippine VAT / Non-VAT percentage tax, withholding tax rules, official receipt numbering/accreditation, POS Permit-to-Use (PTU) / CAS requirements (`taxStatus` is currently `'not-configured'`).
- [ ] **Statutory Payroll & Labor Compliance:** Configure verified SSS, PhilHealth, Pag-IBIG, 13th-month, holiday/night-differential, and BIR withholding tax tables with HR and legal counsel review.
- [ ] **Firebase Production Security & Secrets:** Provision dedicated production Firebase project, replace all demo accounts (`RDV-demo-only`) with real Auth + MFA/password policies, review & deploy least-privilege Firestore Security Rules, and configure automated cloud backups & alerting.
- [ ] **Third-Party Integrations & Migration:** Obtain approved migration & integration plans before connecting existing ERPNext or Loyverse instances, live SMS OTP gateways, payment terminals, or hardware biometric/camera devices.
- [ ] **Privacy & Data Protection Act (RA 10173):** Legal/DPO signoff on camera attendance retention, OTP consent, customer deletion execution SLAs, and investor portal disclosures.
