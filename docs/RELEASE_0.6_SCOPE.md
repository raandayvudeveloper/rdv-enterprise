# Release 0.6 scope: Main Financials, separate entity ledgers, petty cash, AP/AR and controlled consolidation

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.6), `docs/BUSINESS_RULES.md` (legal entities, accounting modes, tax, advances, consolidation), `docs/ACCEPTANCE_TESTS.md` (accounting gates), `docs/modules/05_finance.md`, `docs/ui-references/05_Main_Financials_V1.0.pdf`.

All numbers in this release are SAMPLE / local development data. Tax rules are NOT configured (`taxStatus: 'not-configured'`); missing-receipt expenses are flagged as `non-deductible-pending-review`.

## 1. Goal

Deliver the shared double-entry Main Financials engine across separate legal entity books, supporting manual income and expenses (with optional receipts and maker-checker separation), petty cash and employee cash advance liquidation without double expense, AP/AR posting from matched Release 0.5 delivery billing documents, entity period locks, immutable audited reversals, balanced Trial Balance and standalone P&L, and controlled-entity group consolidation with reciprocal intercompany eliminations.

## 2. In scope (implemented)

- **Chart of Accounts, Entity Policies & Petty Cash (`src/finance.mjs`):**
  - Shared 16-account group reporting chart (`1000` Cash and bank, `1010` Petty cash, `1100` AR, `1150` Employee cash advances, `1200` Intercompany AR, `1500` Property & fleet, `2000` AP, `2100` Payroll liabilities, `2200` Intercompany AP, `3000` Equity, `4000` Royalty revenue, `4100` Service/sales revenue, `4200` Intercompany revenue, `5100` Direct costs, `6100` Operating expenses, `6200` Intercompany expense).
  - Separate per-entity Finance administration modes (`central`, `franchise-managed`, `external`) configurable by `superadmin` (`POST /api/finance/policies/:entityId`).
  - Seeded sample entity petty cash floats (`pettyCashFunds`, ₱25,000.00 opening float per entity).
- **Balanced Double-Entry GL, Period Locks & Immutable Reversals:**
  - `POST /api/finance/journals` validates whole-centavo debits === credits (rejects unbalanced/float inputs `400`), binds every journal to a single `entityId` and open `YYYY-MM` period.
  - `POST /api/finance/journals/:id/reverse` leaves the original entry immutable and posts a swapped `rev__` entry with mandatory audit reason (`409` on duplicate reversal).
  - `POST /api/finance/periods/:entityId/:period/close` locks `(entityId, YYYY-MM)` against new journals, expenses, income, liquidations, billing posts, settlements, or reversals (`409`).
- **Manual Income & Expenses with Optional Receipts & Maker-Checker Separation:**
  - `POST /api/finance/expenses` accepts submissions from `finance`/`superadmin` or authorized department roles (`logistics`, `commissary`, `realestate` scoped strictly to their own entity). Enforces `receiptRef` when `hasReceipt: true` or mandatory `missingReceiptReason` (10+ chars) flagging `missingReceiptReview: true` and `taxTreatment: 'non-deductible-pending-review'` when `hasReceipt: false`.
  - Approval (`POST /api/finance/expenses/:id/approve` requiring `submitter !== approver`) is strictly separated from GL posting (`POST /api/finance/expenses/:id/post`, `409` if duplicate or unapproved).
  - `POST /api/finance/income` & `POST /api/finance/income/:id/post` post Cash/AR and External/Intercompany revenue entries atomically.
- **Petty Cash, Employee Cash Advances & Liquidation (No Double Expense):**
  - `POST /api/finance/advances` + `/release` moves Petty Cash (`1010`) into Employee Cash Advances (`1150`) with zero expense recognition on release.
  - `POST /api/finance/advances/:id/liquidate` clears `1150` atomically, recognizes expense (`6100`) strictly for liquidated items, returns unused cash (`A - E`) to Petty Cash (`1010`), or creates an Employee Reimbursement payable (`2000` + `apArLedger`) when `E > A`. Repeat liquidation returns `409`.
- **AP / AR & Release 0.5 Matched Billing Integration:**
  - `POST /api/finance/ap-ar/from-billing/:billingDocId` posts Release 0.5 `billingDocuments` idempotently into `logistics` / `commissary` AR and GL (`409` on duplicate).
  - `POST /api/finance/ap-ar/:id/settle` settles open AP/AR balances into Cash (`1000`).
- **Trial Balance, Standalone Statements & Controlled-Entity Consolidation:**
  - `GET /api/finance/trial-balance`, `GET /api/finance/statements`, and `GET /api/finance/consolidation`.
  - Consolidation includes **Holdings** and confirmed **100%-owned** subsidiaries (**Logistics**, **Real Estate**) only, eliminates reciprocal intercompany charges (`4200`/`6200` between controlled entities), and explicitly excludes unconfirmed (`principal`, `commissary`) and independent franchise books.
- **UI (`public/app.js`, `public/style.css`):**
  - Upgraded **Main Financials** into a five-tab workspace (`Overview & Consolidation`, `Income & Expenses`, `Petty Cash & Advances`, `AP / AR & Billing`, `GL, Trial Balance & Close`) preserving the Pilot POS sales journal & branch daily closings.
  - Added scoped departmental **Submit expense draft** forms in **Logistics** and **Commissary**.

## 3. Out of scope (deferred to Release 0.7+)

- **Tax rate engine:** Real Philippine VAT / withholding / percentage tax computation (remains explicitly marked `taxStatus: 'not-configured'`).
- **Payroll GL & Assets/Loans schedules:** Shared HR & Employer Payroll (`Release 0.7`), fixed asset depreciation, bank statement CSV import, budgets & forecasts.
- **Confirmed operator/ownership governance updates:** Consolidated entity list dynamically honors verified `entities` ownership records.

## 4. Verification

- `tests/finance.test.mjs` covers unit helpers and F1–F6 (integer centavos, balanced GL, immutable reversals, period locks, receipt vs missing-receipt tax review, maker-checker approval, cash advance liquidation without double expense, controlled-only consolidation with reciprocal elimination, strict role isolation including Customer Intelligence separation, Release 0.5 billing posting, and live Firestore emulator parity).
- All 64 automated tests pass (`node --test tests/*.test.mjs`, including 6 Firebase emulator tests).
- Verified live on `http://localhost:3000` via headless Chromium across `logistics`, `finance`, and `manager` accounts with 0 console errors, 0 CSP violations, and 0 unexpected HTTP errors.
