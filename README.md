# RAAN DAY VU Enterprise — V0.1 development kit

A runnable localhost foundation plus the synchronized V1.0 UI references and implementation specifications for OpenCode. **Not a production ERP/POS.** No live Firebase credentials or actual business records are required or included.

## Quick start (Windows PowerShell or macOS/Linux terminal)
1. Extract the ZIP; open the `rdv-enterprise` folder in a terminal. Install Node.js 22 or later if needed.
2. Run `npm run dev` (no npm install required in demo mode).
3. Open http://localhost:3000. Choose `admin`, password `RDV-demo-only`. Other demo accounts are shown in the login selector. Test `gm`, `manager`, and `marketing` to see different permissions.
4. Run `npm test` in a separate terminal. Stop the server using Ctrl+C.
5. From the project root, run `opencode` (assuming already installed), then paste the prompt in `docs/OPENCODE_START.md`.

Demo mode persists local data in `.local/state.json`; delete only this local file with the server stopped if you want to reset the sample data. The server listens on loopback only. Demo accounts and passwords are public and are not suitable for deployment.

## Optional Firebase/Firestore emulator mode
Use a separate terminal for each command. Install dependencies with `npm install` (internet required). Install a supported Java runtime for the Firestore emulator and follow Firebase CLI setup instructions. Then run:

```sh
npm run emulators
```

In a second terminal:

```sh
npm run dev:firebase
```

Open http://localhost:3000; the emulator UI is at http://localhost:4000. The script explicitly targets `demo-rdv-enterprise` and loopback ports 8080 and 9099. It seeds sample documents and Firebase Auth emulator accounts. Emulator mode is provided as an unverified integration path; the included tests exercise the dependency-free local mode. Do not substitute live cloud credentials or a production project ID. The checked-in Firestore rules deny all direct client access; server-side access must enforce authorization, because Admin SDKs bypass those rules. Do not deploy these rules to an existing production project.

## What works in this release (1.0 Local RC — local demo & Firebase emulator)
- All 14 role-scoped enterprise & portal modules implemented incrementally across Releases 0.1–0.10 plus 0.3b offline POS resilience, 0.3c multi-tender/shifts/breakdowns, the Release 1.0 Cutover Preparation Pack (`src/compliance.mjs`, `firestore.indexes.json`, `scripts/backup-local.mjs`, `scripts/restore-local.mjs`, `docs/MIGRATION_PLAN.md`), the Operational Excellence & Dry-Run Tooling Pack (`src/export-utils.mjs`, KDS `open->in-progress->prepared->served` + Order Status Board, formula-safe CSV exports, `scripts/dry-run-import.mjs`, `samples/migration/*`), the Enterprise Completeness Pack (`src/brand.mjs` maker-checker royalty changes & central-agent GL settlements, Commissary preproduction batches, Cafe GM multi-store comparison / tables / waitlist / checklists, Finance budgets / bank reconciliation / 30-60-90 forecast, and privileged step-up MFA), the Enterprise Operations & Lifecycle Expansion Pack (RDV Rewards digital menu / mobile pickup orders / support, HR recruitment & workforce analytics, Finance fixed asset depreciation & recurring expenses, and Cafe Menu Engineering & 7-day forecast), the Platform Infrastructure & Operations Pack (transactional event `outbox` with consumer deduplication & dead-letter reconciliation, scoped private attachments vault with magic-byte/SHA-256 verification, and checked-in OpenAPI 3.1 contract `docs/openapi.json`), the Final UAT Readiness Pack (`src/catalog.mjs` balanced POS discounts + cashier/discount breakdowns, `src/readiness.mjs` automated diagnostics & 6 two-person signoff gates, and `scripts/verify-readiness.mjs`), Option A (installable PWA shell, `@media print` 58mm/80mm thermal receipts & business documents, plus offline `Dockerfile` / `firebase.staging.json.template` / `docs/STAGING_DEPLOY_RUNBOOK.md`), Option B (multi-day IndexedDB offline POS cold-start queue, 30-day catalog TTL + stale-snapshot audit exception, idempotent `/api/pos/offline-logs`, 58mm ESC/POS Bluetooth printing, and `mobile-pos-android/` Capacitor APK + SPP plugin workspace), and the Android CI/UAT Handoff Pack (`public/api-config.js` configurable server URL, opt-in `RDV_ALLOWED_ORIGINS`, `mobile-pos-android/scripts/configure-android.mjs`, `.github/workflows/ci-and-apk.yml`, `docs/UAT_TEST_SCRIPTS.md`).
- Local JSON persistence (`.local/state.json`), checksummed CLI backup/restore scripts, offline CSV migration dry-run validator (`npm run migration:dry-run`), static/contract readiness gate (`npm run verify:readiness`), opt-in Wi-Fi LAN tablet dev runner (`npm run dev:lan` with `RDV_LAN_DEV=1` for `mobile-pos-android/` APK testing), and parity against local Firebase Auth + Firestore emulators (`demo-rdv-enterprise`, loopback ports `8080` and `9099`).
- Verified by 143 automated tests (`node --test tests\*.test.mjs`, including 21 Firebase emulator tests/checks across `LD1`–`LD2`, `AC1`–`AC3`, `OB1`–`OB4`, `OA1`–`OA3`, `UAT1`–`UAT4`, `PO1`–`PO4`, `LF1`–`LF5`, `E1`–`E6`, `OP0`–`OP4`, `CP0`–`CP4`, `PP0`–`PP5`, `O0`–`O5`, and `R1`–`R5`).
- **Pre-production status:** Local Release Candidate only (`taxStatus: 'not-configured'`, illustrative sample data, no live cloud Firebase, BIR, statutory payroll, SMS, or ERPNext/Loyverse integrations). See `docs/RELEASE_1.0_READINESS.md` for backup/restore and required pre-production legal/business signoffs.

## Project map
`AGENTS.md` is the persistent OpenCode instruction file; `docs/` contains architecture, rules, planned data model/API, permissions, roadmap, module specifications and acceptance criteria. `docs/ui-references/` includes all 17 individual synchronized PDFs plus the master PDF. `src/` is the local backend and storage adapter; `public/` is the responsive RDV web UI; `tests/` contains local tests. The current minimal Node.js/plain JS implementation is intentional; use OpenCode to migrate incrementally to TypeScript and the target UI stack if appropriate. Never rewrite or migrate a live project without review.

If you already have an OpenCode repository, extract into a separate folder, inspect and compare before merging. Do not overwrite existing `.env`, Firebase configuration or app files.
