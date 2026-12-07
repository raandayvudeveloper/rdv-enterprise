# ERPNext & Loyverse Migration & Dry-Run Blueprint (Zero Live Connections)

Status: **PLANNING / DRY-RUN SPECIFICATION ONLY**. Do NOT connect to live ERPNext or Loyverse instances, import live customer PII, or mutate production records without separate explicit approval, reviewed backups, and legal/finance signoff.

## 1. Boundary & Golden Rules

1. One source of truth per ledger; never run split active writes across ERPNext/Loyverse and RDV simultaneously.
2. Convert all monetary values strictly into **integer centavos** (`100` centavos = ₱1.00) and all stock into **integer base units** (`g` / `pc`) during ETL dry runs; reject NaN or floating-point rounding drift.
3. Exclude unconfirmed branch ownership/royalty splits from automatic cutover; require explicit Governance/Holdings review first.

## 2. Entity & Module Mapping Table

| Legacy System | Legacy Artifact / Export | Target RDV Collection / API | Transformation & Validation Gate |
|---|---|---|---|
| **Loyverse** | Items, Variants & Modifiers CSV | `items`, `boms`, `prices` (`POST /api/items`, `boms`, `prices`) | Separate raw ingredients (`g`) from packaging (`pc`) and finished SKUs; assign effective dates & require maker-checker publish approval |
| **Loyverse** | Receipts & Shifts Export CSV | `sales`, `journalEntries`, `shifts` (historical archive only) | Import historical baselines read-only for cutoff period only; do NOT replay historical Loyverse sales against post-cutover opening stock |
| **Loyverse** | Customer Directory CSV | `customers`, `pointsBalances` | Require explicit RA 10173 privacy review; preserve `marketingOptOut`; grant CRM visibility ONLY to `marketing` and `superadmin` |
| **ERPNext** | Company & Chart of Accounts | `entities`, `accountsChart`, `accountingPeriods` | Verify legal entity separation (`holdings`, `principal`, `commissary`, `logistics`, `realestate`); reconcile opening Trial Balance (`debits === credits`) before locking cutoff period |
| **ERPNext** | Suppliers & Warehouse Stock | `suppliers`, `centralStock`, `stockMovements`, `stockBalances` | Load verified physical count as `opening` ledger movement per branch/commissary; run `GET /api/stock/reconciliation` verifying `balanceMatchesLedger === true` |
| **ERPNext** | Employees & Salary Structures | `employees`, `hrPolicies` | Configure independent employer payroll mode (`central`, `franchise-managed`, `external`); strip any raw secrets; set new attendance kiosk PIN hashes |

## 3. Staged Dry-Run Execution Sequence

1. **Snapshot Legacy Exports:** Export read-only CSV/JSON snapshots from Loyverse/ERPNext to a secure offline staging directory; record SHA-256 checksums.
2. **Backup Target Store:** Run `npm run backup:local` (or cloud Firestore managed export in staging) and confirm checksum passes.
3. **Run Offline CSV Dry-Run Validator (`scripts/dry-run-import.mjs`):**
   - Execute `node scripts/dry-run-import.mjs` (or `npm run migration:dry-run`) against `--items`, `--stock`, and `--tb` CSV files (sample fixtures under `samples/migration/`).
   - Confirm `"ok": true`, `"liveConnection": false`, and `"balanced": true` (zero floats, zero duplicate SKUs, balanced integer centavo Trial Balance per entity) before loading any staging emulator data.
4. **Transform & Dry-Run Load (Local Emulator First):** Load opening Chart of Accounts balances, Catalog/BOMs, and physical opening stock counts into the **local Firebase emulator** (`demo-rdv-enterprise`).
4. **Reconciliation Gate:**
   - Verify Trial Balance per legal entity (`debits === credits`).
   - Verify `stock/reconciliation` shows `balanceMatchesLedger === true` for 100% of SKUs across all 10 branches.
   - Verify `Tax & Statutory` rules match BIR COR and DOLE/HR signoff references (`POST /api/compliance/tax-preview`).
   - Verify `firestore.rules` denies all direct browser/client reads & writes (`403`).
5. **Rollback Procedure:** If any reconciliation variance exceeds ₱0.00 or 0 units, halt cutover immediately and restore the pre-migration snapshot via `npm run restore:local -- --backup <file>`.
