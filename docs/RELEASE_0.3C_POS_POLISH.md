# Release 0.3c scope: Multi-Tender / Split POS Payments, Cash Drawer Shifts, Breakdown Reports & Exception Resolution

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/BUSINESS_RULES.md` (Cafe: cash drawer open/close, mixed payments, Loyverse-style breakdown reports), `docs/RELEASE_0.3_SCOPE.md`, `docs/RELEASE_0.3B_OFFLINE_POS.md`.

All tenders (`cash`, `ewallet`, `card`, `split`), drawer floats, and reports in this release are SAMPLE / local development workflows (`taxStatus: 'not configured'`). Real payment gateway/terminal integrations and BIR receipt accreditation require separate production cutover approval.

## 1. Goal

Upgrade Cafe Operations from cash-only single-drawer transactions to **multi-tender / split payments**, **cash drawer shift open/close variance tracking**, **Loyverse-style payment & item breakdown reporting**, and **central/Finance resolution of operational & offline POS exceptions**.

## 2. In scope (implemented)

- **Multi-Tender & Split Payments (`src/catalog.mjs`):**
  - Extended `chart` with `'1020 E-Wallet / GCash Clearing'` (`chart.ewallet`) and `'1030 Card Settlement Clearing'` (`chart.card`).
  - Replaced `validateCash` with `validatePayment(paymentInput, totalCentavos)` supporting:
    - `cash`: preserved 3-key shape `{method, tenderedCentavos, changeCentavos}`.
    - `ewallet` & `card`: exact amount match + 4–40 char `referenceNo` (rejecting invalid tenders with `400`).
    - `split`: 2–4 normalized legs (`cash`, `ewallet`, `card`) summing to exact sale total.
  - Updated `journalEntry(...)` so sales and refunds post balanced multi-leg debits/credits across the exact clearing accounts. Offline queue sync remains strictly `cash`-only offline.
- **Cash Drawer Shifts & Breakdown Reports (`src/catalog.mjs`, `src/store.mjs`):**
  - Added `shifts` collection and `computeShiftCashSummary(shift, sales)` calculating live & closed `expectedCashCentavos = openingFloatCentavos + cashSalesCentavos - cashRefundsCentavos` and drawer `varianceCentavos`.
  - Added `GET /api/shifts`, `POST /api/shifts/open` (rejects duplicate open shift on same terminal `409`), and `POST /api/shifts/:id/close` (atomic `store.commit` + `audit` `shift.closed`).
  - Added `computeSalesBreakdown` & branch-scoped `GET /api/reports/breakdown?branchId=...&date=YYYY-MM-DD` summarizing `byPaymentMethod`, `byItem`, `byTerminal`, and `shifts`.
- **Exception Resolution (`src/catalog.mjs`):**
  - Added `POST /api/exceptions/:id/resolve` restricted to `superadmin`, `commissary`, and `finance` (`403` + `access.denied` for branch manager/cashier/GM), resolving `short-stock`, `offline-price-variance`, `offline-closed-day`, and `offline-closed-day-hold` records atomically with full audit (`exception.resolved`).
- **UI (`public/app.js`) & Verification (`tests/pos-polish.test.mjs`):**
  - Added payment method switcher + conditional tender/reference/split fields (`.hidden`, zero inline HTML `style=`), `Cash drawer shifts` open/close UI + `Sales by payment method` / `Sales by item` breakdown tables on `Daily Close & Journal`, and `Operational & POS exceptions` with `Resolve` actions in **Catalog & Stock**.
  - Verified with 5 automated tests (`PP0`–`PP5` including Firebase Auth/Firestore emulator parity) and a live 50-request browser walkthrough on `http://localhost:3000` (0 console errors, 0 CSP violations, 0 HTTP >= 400 errors).
