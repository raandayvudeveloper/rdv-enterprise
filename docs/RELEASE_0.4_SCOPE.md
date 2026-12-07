# Release 0.4 scope: Commissary, stock evidence, local procurement and compliance cases

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.4), `docs/BUSINESS_RULES.md` (catalog, stock and procurement), `docs/ACCEPTANCE_TESTS.md` (procurement & compliance gates), `docs/modules/07_commissary.md`, `docs/ui-references/07_Commissary_V1.0.pdf`.

All numbers in this release are SAMPLE data. Nothing here is a real price, cost, supplier, stock figure, or accounting posting.

## 1. Goal

Deliver central commissary control over sourcing policies, approved local suppliers, replenishment rules, supply order release, branch stock evidence (counts, waste, local purchase receipts), and neutral supply compliance investigation cases — while proving branch and GM roles cannot edit sourcing policies, rules, supply orders, or stock balances directly.

## 2. In scope (implemented)

- **Central master controls (`src/commissary.mjs`):**
  - Approved suppliers (`suppliers`), SKU sourcing policies (`sourcingPolicies`: `commissary-exclusive`, `approved-local`, `exception-only` with pack size, supply price in integer centavos, and local spend cap), replenishment rules (`replenishmentRules`: `minDays`, `targetDays`, `leadTimeDays`, `safetyStockQty`, `packSizeQty`, `defaultDailyDemandQty`), and central warehouse stock (`centralStock`).
  - Added sample `fresh-lettuce` SKU (`approved-local`) alongside commissary-exclusive SKUs (`espresso-beans`, `paper-cup-12oz`, `lid`, `ice-cup`).
- **Branch stock evidence & local procurement:**
  - `POST /api/waste` (branch evidence only) -> central `POST /api/waste/:id/approve` (atomic stock balance decrement + immutable `waste` ledger movement) or `POST /api/waste/:id/reject`.
  - `POST /api/purchase-requests` (manager only, branch-scoped): enforces SKU sourcing policy (commissary-exclusive blocked with `403` + `purchase.policy.blocked` audit unless formal exception justification >= 10 chars; unapproved supplier blocked with `403`; over-cap requires justification), central approve/reject, branch receipt evidence (`POST /api/purchase-requests/:id/receive`), and central receipt verification (`POST /api/purchase-requests/:id/verify-receipt` -> atomic `+receivedQty` ledger movement + `EXP-LP-...` expense link reference).
- **Automatic replenishment & supply order release:**
  - `GET /api/commissary/replenishment-preview`: deterministic integer demand/coverage/lead-time/safety-stock/pack-size math (`computeReplenishment`) flagging negative stock as `Negative / Review (safeguard)`.
  - `POST /api/supply-orders`: central release reserves/decrements `centralStock`, creates `supplyOrders/{id}`, creates branch ETA/billing notification (`notifications`), and audits `supply.order.released`. Branch managers and GMs see read-only inbound supply orders scoped to their authorized branch(es).
- **Supply compliance & investigation cases:**
  - `GET /api/compliance/dashboard`: flags negative book stock and count variance gaps as neutral investigative signals (*"Investigative signal — not proof of unauthorized purchase"*).
  - `POST /api/compliance/cases`, `POST /api/compliance/cases/:id/note` (`branch-explanation` allowed for branch managers; central findings/recount requests central-only), and `POST /api/compliance/cases/:id/resolve`.
- **UI (`public/app.js`):**
  - Five-tab **Commissary** workspace (`Overview & Stock Health`, `Replenishment & Supply Orders`, `SKU Policies & Suppliers`, `Waste & Local Procurement`, `Compliance & Cases`).
  - Branch & GM enhancements in **Catalog & Stock** (waste submission, local purchase requests & receipts, read-only inbound supply order ETAs, compliance case explanations, updated reconciliation rows).

## 3. Out of scope (deferred to Release 0.5 / 0.6+)

- **Release 0.5 (Logistics):** Fleet/truck/driver assignment, dispatch manifests, GPS samples, proof of delivery (POD), branch receiving confirmation against supply orders, partial delivery & dispute workflows.
- **Release 0.6 (Main Financials):** Full multi-entity general ledger posting for `EXP-LP-...` local purchase expenses, supplier invoices, accounts payable, and intercompany transfer settlements.
- **Later:** Commissary production batches & preproduction BOM consumption, departmental HR/payroll/KPIs.

## 4. Verification

- `tests/commissary.test.mjs` covers C1–C6 (replenishment integer math, branch/GM API denials + `access.denied` audit, waste evidence vs. central posting, local purchase policy gates & receipt verification, supply order release & central stock reservation, compliance investigation cases, and Firestore emulator parity).
- All 52 automated tests pass (`node --test tests/*.test.mjs`, including 4 Firebase emulator tests).
