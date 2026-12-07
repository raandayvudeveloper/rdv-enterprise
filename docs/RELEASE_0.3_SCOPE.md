# Release 0.3 scope: POS pilot, service displays and sale-linked accounting primitives (PROPOSED)

Status: IMPLEMENTED (`0.3a` online pilot + `0.3b` offline-capable queue in `docs/RELEASE_0.3B_OFFLINE_POS.md` + `0.3c` multi-tender/split payments, drawer shifts, breakdown reports & exception resolution in `docs/RELEASE_0.3C_POS_POLISH.md`). Built: cash/ewallet/card/split POS terminal with open/held tickets & void-before-payment, offline cash queue + local KDS tickets + idempotent batch sync (`POST /api/pos/offline-sync`), cash drawer shifts open/close variance, Loyverse-style payment/item breakdowns (`GET /api/reports/breakdown`), terminal branch-scoping, persistent receipt & refund history, Kitchen/Bar Display (KDS), balanced multi-tender sales journal (tax not configured), daily close period lock, GM/superadmin multi-branch oversight, and Finance journal view. Deferred to production cutover: encrypted native SQLite/hub hardware, live card/e-wallet gateway APIs, BIR receipts and tax computation.

Sources: DEVELOPMENT_ROADMAP (0.3), MASTER_ARCHITECTURE (POS offline rules), BUSINESS_RULES (POS, stock, payments), ACCEPTANCE_TESTS (POS/BOM gate), modules/10_cafe.md.

All numbers are SAMPLE data. Nothing here is a real price, payment, receipt, or tax figure.

## 1. Goal

Replace the 0.2 stand-in sales endpoint with a pilot point-of-sale that a branch can use for real service in a demo environment, then prove the roadmap's POS gate: 10 Hot Americanos end-to-end.

Success means: a cashier can take an order on a pilot terminal, the kitchen/bar display sees it, the sale is recorded once, stock is consumed once (0.2 ledger), and a simple sales journal shows balanced entries for the sale.

## 2. In scope (0.3a, online pilot)

| Area | What is built | Notes |
|---|---|---|
| POS terminal screen | Cashier view: pick items, quantities and modifiers (iced/hot, dine-in/takeaway), total, mark as paid by cash | Demo only. No real payment provider |
| Order lifecycle | Order states: open, sent to kitchen, ready, served, paid, voided. Explicit state machine | Only transitions defined here are allowed |
| Kitchen / bar display (KDS) | Read-only station view of open orders with timestamps; "prepared" button | Preparation events do not change stock |
| Sale posting | Paying an order calls the 0.2 sale ledger with the order ID as the idempotency key | Stock consumed once per paid order |
| Void and refund | Void before payment (no stock movement). Refund after payment reuses 0.2 rules (restore only if recoverable and central) | Refund reason required |
| Terminal identity | Each terminal has its own credential scope; cashier signs in per shift | Terminal list managed by central role |
| Sales journal | One balanced journal entry per paid order: cash debit, sales credit, output-tax line only if the tax setting is configured (default off, flagged) | Journal is internal; not a BIR or accounting filing |
| Daily sales report | Per branch and per business date: order count, gross, refunds, voids, cash total | Branch sees own branch; GM sees assigned stores; central sees all |
| Sample data | Two pilot terminals at Ozamiz Main, one KDS screen, sample cash payments | Sample labels on every screen |

## 3. Out of scope (later)

- Encrypted native SQLite / dedicated local hardware hub & UPS backup power (0.3b implements browser `localStorage` queue + HMAC-signed snapshot + idempotent server replay for local development; see `docs/RELEASE_0.3B_OFFLINE_POS.md`).
- Real payment providers, card terminals, QR payments, e-wallets, cash drawer hardware.
- Official receipts, BIR registration, SI/OR numbering, sales invoices, VAT computation for filing. The journal leaves tax off by default and says so.
- Loyalty earn/redeem (RDV Rewards, 0.10), customer lookup, Customer Intelligence.
- Printer, KDS hardware, kiosk displays. The KDS is a browser screen only.
- Inventory transfers, procurement, invoices (0.4 and later).
- Payroll, attendance, HR, Finance workspace (only the journal entries are created here).

## 4. Business rules to enforce

1. An order is priced at the price in effect at the moment it is paid, using the 0.2 price versions (business date Asia/Manila). Changing a price mid-order does not change a paid order.
2. Stock is consumed once, at payment, using the recipe version effective at the sale date. Preparation or serving events never move stock.
3. A void before payment creates no stock movement and no journal entry. A void after payment is not allowed; the cashier must refund.
4. A refund after payment follows 0.2 rule 5 (restore only if recoverable and posted by a central role) and creates a reversing journal entry, never edits the original.
5. Each journal entry balances (debits equal credits) and is immutable. Corrections are reversals.
6. A closed business date cannot receive new journal entries (period lock). Opening a closed date needs central approval (out of scope for 0.3a; the date is simply closed when the daily report is generated).
7. Every payment, void, refund and close writes the audit trail with actor, branch, terminal and reason.
8. Branch roles cannot change menu, prices, recipes or stock balances from the POS.
9. A cashier sees only their terminal's open orders and their own shift totals. Managers see their branch.
10. Duplicate submission of "pay" for the same order returns the first result and posts nothing new.

## 5. Acceptance tests

| ID | Test | Pass condition |
|---|---|---|
| P1 | Terminal sign-in is branch-scoped | A cashier on a terminal in Ozamiz Main cannot open an order on another branch's terminal (403, audited) |
| P2 | Create order with modifiers | Iced and dine-in lines priced and recipe-matched (iced recipe used) |
| P3 | Order lifecycle transitions | Only allowed transitions succeed; skipping a state is refused |
| P4 | Ten Hot Americanos end-to-end (roadmap gate) | 10 orders of 1 Hot Americano each, or one order of 10: beans −200 g, cups −10, lids −10 exactly once; total ₱1,200.00 |
| P5 | Pay retry | Same pay request twice: one sale, one journal entry, one stock movement set |
| P6 | Void before payment | No stock movement, no journal entry |
| P7 | Refund after payment | Journal reversal created; original entry unchanged; stock restored only when recoverable and central |
| P8 | Journal balance | Every entry debits equal credits; closed business date rejects new entries |
| P9 | Price change mid-order | Order priced at payment time; a price version effective after payment does not change the paid order |
| P10 | KDS | Shows open orders for its station only; "prepared" does not move stock |
| P11 | Daily report | Totals equal the sum of paid orders, refunds and voids for the business date; branch/GM/central scopes enforced |
| P12 | Emulator parity | P4 and P5 pass against the Firestore emulator |

## 6. Data model (proposed)

- `terminals/{id}`: branchId, name, status, credential hash (never raw)
- `orders/{id}`: branchId, terminalId, cashierId, state, lines [{itemId, qty, modifiers, unitPriceCentavos}], totalCentavos, createdAt, paidAt, businessDate
- `payments/{orderId}`: amountCentavos, method ("cash" only in 0.3a), paidAt, businessDate, idempotency key
- `journalEntries/{id}`: businessDate, branchId, lines [{account, debitCentavos, creditCentavos}], sourceId (order or refund), reversesId (nullable), createdAt
- `dailyClosings/{branchId_date}`: totals, closedAt, closedBy (once closed, immutable)

Reuse the 0.2 `sales`, `stockMovements`, `stockBalances` and `exceptions` collections for stock; do not duplicate the ledger.

## 7. Decisions needed from owner before coding

1. **Scope split:** approve 0.3a (online pilot, this document) and defer 0.3b (offline replay) to a later release.
2. **Payment:** cash only in the pilot. Approve, or name another method to demo.
3. **Tax:** default off in the journal, with a visible "tax not configured" flag. Confirm you do not want VAT computed in 0.3a.
4. **Chart of accounts:** use a minimal sample set (Cash, Sales, Refunds, Voids, Sales tax payable (off)). Confirm the names, or give the accounting team's list.
5. **Who closes the day:** branch manager closes, central sees the closing. Confirm.
6. **Terminals:** two pilot terminals at Ozamiz Main. Confirm the count and names.

## 8. Known risks

- Offline selling is the single largest operational risk for a café. The pilot is online-only, so it must not be presented as ready for real service without 0.3b.
- Journal entries are internal records only. Real accounting, tax and BIR compliance need the business and legal review that the project rules require before any production use.
- Firestore: pay must write order, payment, journal, stock and audit in one bounded transaction (per the 0.2 commit pattern). Hot-spot load at one branch is out of scope for sample volumes.

## 9. Definition of done

- P1–P12 pass on the demo store, and P4, P5, P12 pass on the emulator.
- Changelog lists changed files, test counts, and the offline gap clearly.
- Every POS screen is labeled as pilot, sample data, no payments.
