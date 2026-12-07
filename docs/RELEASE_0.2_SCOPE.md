# Release 0.2 scope: catalog, BOM, price and stock ledger (local demo, sample numbers)

Status: APPROVED by owner and IMPLEMENTED on the local demo store and Firestore emulator. See CHANGELOG for the exact list of tests and known limitations.

Implementation notes (differences from the proposal):
- Added a sixth sample item, `ice-cup` (ice-serving cup), so the Iced Americano recipe differs from the hot recipe (test A7).
- Recipe drafting is available through the API only; the UI creates price drafts only.
- Reconciliation is available through the API (`GET /api/stock/reconciliation`); the screen does not show it yet.
- Item edit change requests are not implemented; items can be created, not edited.
- Count posting has a known race with sales posted at the same moment (see CHANGELOG).

Sources: DEVELOPMENT_ROADMAP (0.2), BUSINESS_RULES (menu, BOM, stock, reconciliation), DATABASE_SCHEMA (money in centavos, quantities in smallest unit), PERMISSIONS_MATRIX, modules/01_brand.md, modules/07_commissary.md.

All numbers in this release are SAMPLE data. Nothing here is a real price, cost, recipe or stock figure.

## 1. Goal

Build the first business vertical slice on the local demo and the Firebase emulator:
central item master, versioned recipe (BOM), versioned retail price, and an append-only stock ledger per branch that is updated from sales events exactly once.

Success means: the sample Hot Americano sale example from BUSINESS_RULES works end-to-end and is tested, and branch roles provably cannot change menu, price, BOM, supplier or stock balances through the API.

## 2. In scope

| Area | What is built | Notes |
|---|---|---|
| Item master | Items (ingredient, packaging, finished item) with unit `g` or `pc`, integer quantities only | Central roles create/edit; changes go through approval |
| Versioned BOM | Recipe versions per finished item with effective date; components with integer quantity in smallest unit | Published versions are immutable; new version preserves history |
| Versioned price | Retail price in centavos per finished item, effective-dated | Same immutability rule |
| Sales event (stand-in for POS) | One API that accepts a sale: sale ID (idempotency key), branch, line items, modifiers, timestamp | Not a POS. No payments, no receipts. Clearly labeled |
| Stock ledger | Append-only movements per branch and item: sale consumption, count adjustment (central only), refund restore (only if authorized and physically recoverable) | Balance is derived from ledger and cached per branch/item |
| Physical count | Branch submits count as evidence; central reviewer posts the adjustment | Branch never edits balance directly |
| Reconciliation view | Opening + receipts − consumption − waste − outbound + inbound vs counted; gaps flagged | Gap = investigative signal, not an accusation |
| Approvals | BOM, price and item-master changes reuse the existing two-person approval engine | Same rules as entity changes |
| Sample data | 1 finished item (Hot Americano), 1 variant (Iced), 2 packaging items, 1 bean item, 10 branches with opening stock | Example numbers, labeled as sample |

## 3. Out of scope (later releases)

- Real POS, KDS, payments, receipts, offline POS replay, cash handling
- Supplier invoices, purchase orders, accounts payable, general ledger posting
- Logistics dispatch, transfers between branches (only the data shape is reserved)
- Commissary production batches and preproduction
- Payroll, HR, Finance, Customer Intelligence, rewards
- Firestore security rules deployment, production anything

## 4. Sample data (proposed)

| Item | Unit | Type |
|---|---|---|
| Hot Americano | pc | finished |
| Iced Americano | pc | finished |
| Espresso beans | g | ingredient |
| Paper cup (12 oz) | pc | packaging |
| Lid | pc | packaging |

BOM v1 (effective 2026-11-01), Hot Americano: 20 g beans, 1 cup, 1 lid.
BOM v1, Iced Americano: 20 g beans, 1 cup, 1 lid, 1 ice-serving cup (placeholder for iced modifier).
Retail price v1 (effective 2026-11-01), Hot Americano: ₱120.00 = 12000 centavos. Iced: ₱130.00 = 13000 centavos. Sample only.
Opening stock per branch: 5000 g beans, 500 cups, 500 lids. Sample only.

Matches BUSINESS_RULES example: 10 Hot Americanos = 200 g beans, 10 cups, 10 lids.

## 5. Data model (proposed, matches DATABASE_SCHEMA style)

- `items/{id}`: name, unit (`g`|`pc`), type, status, version
- `boms/{id}`: itemId, version, effectiveDate, components [{itemId, qty}] (bounded list), status (draft|published), approval link
- `prices/{id}`: itemId, version, effectiveDate, priceCentavos, status
- `sales/{saleId}`: branchId, lines [{itemId, qty, variant}], soldAt (UTC), businessDate (Asia/Manila), status
- `stockMovements/{id}`: branchId, itemId, qtyDelta (integer), reason, sourceId (saleId or count id), createdAt, actor
- `stockBalances/{branchId_itemId}`: balance (integer), updatedAt, derived from movements
- `counts/{id}`: branchId, itemId, countedQty, submittedBy, status (submitted|posted)

Rules: no floats; all quantities integers in the item's smallest unit; a published BOM/price is never edited, only superseded.

## 6. Commands and queries (API)

Central (superadmin / commissary):
- `POST /api/items` and `POST /api/items/:id/change-requests` (approval required for edits)
- `POST /api/boms` (draft), `POST /api/boms/:id/publish` (creates approval request), `POST /api/approvals/:id/approve` (existing engine)
- `POST /api/prices` (draft), publish via the same approval path
- `POST /api/counts/:id/post` (central review posts adjustment)
- `GET /api/stock/balances?branchId=`, `GET /api/stock/reconciliation?branchId=&itemId=`

Branch (manager, cashier):
- `POST /api/sales` (idempotent by `saleId`; sale is recorded and stock consumed exactly once; returns the same response for a repeated `saleId`)
- `POST /api/counts` (count evidence only)
- `GET /api/stock/balances` for own branch only (read-only)

Denied for branch roles (test required): any `POST`/`PATCH` on items, BOMs, prices, approvals, stock adjustments; any read of other branches.

## 7. Business rules this release must enforce

1. A sale consumes stock using the BOM version effective at `soldAt` (Asia/Manila business date), and the price in effect at `soldAt`. Later changes never alter a past sale.
2. Consumption is posted once per `saleId`. Retried requests return the stored result and post nothing new.
3. Made-to-order consumption happens on sale completion. Preproduction is not in this release.
4. Sales are never rejected because stock is short. A short balance is recorded and flagged as an exception for review (policy from BUSINESS_RULES: do not silently reject paid sales; post a controlled exception).
5. Refunds restore stock only if the refund is marked physically recoverable and authorized by a central role. Default is no restoration.
6. Count adjustments are posted by central reviewers only; the branch submits evidence.
7. BOM, price and item changes need a second superadmin (or the designated central approver) to approve. Self-approval is refused.
8. Every write records actor, scope, reason and time in the audit trail.

## 8. Acceptance tests

Each item below becomes an automated test (demo store) and, where it touches the ledger, an emulator test.

| ID | Test | Pass condition |
|---|---|---|
| A1 | Item master accepts integer quantities only and rejects decimals or unknown units | 400 on `20.5 g`, `1.5 pc`, unit `kg` |
| A2 | Published BOM is immutable; a new version preserves the old one | Editing v1 is refused; v2 with effective date later leaves v1 sales unchanged |
| A3 | Ten Hot Americanos at Ozamiz Main | Beans −200 g, cups −10, lids −10 exactly once |
| A4 | Repeating the same `saleId` (simulated retry, out-of-order duplicate) | Same response; balances unchanged the second time |
| A5 | Two concurrent sales with different `saleId` | Both recorded; balances equal sum of both; no lost update |
| A6 | Price versioning | Sale at 12000 centavos before a v2 price at 13500 keeps 12000; a sale after v2 uses 13500 |
| A7 | Iced variant consumes its own BOM | Iced BOM components consumed, not Hot BOM |
| A8 | Short stock | Sale is accepted; balance goes negative in ledger; an exception record is created for review |
| A9 | Refund without recoverable flag | Stock not restored |
| A10 | Refund with recoverable flag by branch role | Refused (403). Only central roles may restore |
| A11 | Branch manager attempts to edit an item, BOM, price, balance or approve a change | 403 for each; each attempt audited as `access.denied` |
| A12 | Branch manager reads balances | Own branch only; other branches 403 |
| A13 | Count submitted by branch, posted by central | Balance unchanged until central posts; posted adjustment creates a ledger movement |
| A14 | Reconciliation example | Opening 5000 g + receipts 0 − consumption 4000 g − waste 0 = theoretical 1000 g; count 1000 g → no gap. Count 0 g with 1000 g theoretical → gap 1000 g flagged as signal |
| A15 | BOM or price change | Needs second approver; self-approval 403; approved change applies only from its effective date |
| A16 | Emulator parity | A1–A15 relevant subset passes against the Firestore emulator (same commit semantics as governance) |

Test coverage target: every rule in section 7 has at least one test that would fail if the rule were removed.

## 9. Known gaps and risks

- The sales endpoint is a stand-in for POS. Real POS integration, offline replay and payments are later releases; this must be labeled in the UI and CHANGELOG.
- Monthly royalty figures (0.1) are not linked to these sales yet. Linking sales to royalty sales base is a follow-up; it needs the contract definition of eligible gross sales.
- Negative stock policy (rule 4) is a business decision. Proposed default: allow and flag. Needs owner confirmation.
- Firestore: sale + balance + movement writes must fit one bounded transaction (per-branch-item documents, not a global counter). Hot-spot writes for one busy item at one branch need a sharded or per-minute design if load grows; not in scope for sample volumes.
- npm audit warnings from dev tools remain; not addressed here.

## 10. Decisions needed from owner before coding

1. Approve the sample items, BOM and prices in section 4 (sample only).
2. Approve negative-stock policy (rule 4: allow and flag).
3. Confirm the refund/recovery rule (rule 5) and which central role may restore stock.
4. Confirm the commissary role may create items and BOM drafts, while only the superadmin and a second approver publish.
5. Confirm the sales endpoint is acceptable as a labeled stand-in until POS is built.

## 11. Definition of done

- All A1–A15 automated tests pass on the demo store; A16 passes against the emulator.
- Changelog entry lists every changed file and test count.
- Governance screen unchanged in behavior; a new Catalog screen shows items, current BOM and price (read-only for branches), and the reconciliation example.
- No real business data; all numbers labeled SAMPLE.
