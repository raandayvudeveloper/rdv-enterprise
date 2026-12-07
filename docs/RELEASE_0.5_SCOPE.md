# Release 0.5 scope: Logistics, dispatch, GPS, POD, branch receipt, disputes and matched billing

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.5), `docs/BUSINESS_RULES.md` (procurement, dispatch, receiving & disputes), `docs/ACCEPTANCE_TESTS.md` (logistics & receipt gates), `docs/modules/08_logistics.md`, `docs/ui-references/08_Logistics_V1.0.pdf`.

All numbers in this release are SAMPLE data. Nothing here is a real vehicle, driver, GPS track, invoice, or accounting posting.

## 1. Goal

Connect Commissary supply order releases (`supplyOrders`) to Logistics dispatch, fleet management, scoped GPS checkpoints, digital Proof of Delivery (POD), branch receipt confirmation into the shared stock ledger (without double posting), separate delivery dispute resolution, and matched `invoice` / `internal-transfer` billing documents.

## 2. In scope (implemented)

- **Fleet & Route Rates (`src/logistics.mjs`):**
  - Seeded 5 sample vehicles (`trk-01`..`trk-05`, with `trk-05` in maintenance) and 10 branch route rates (`routeRates`: `estCostCentavos`, `serviceRateCentavos`).
  - `POST /api/logistics/vehicles`, `POST /api/logistics/vehicles/:id/status`, `POST /api/logistics/route-rates/:branchId` restricted to `logistics` and `superadmin` (`403` + `access.denied` for branch/GM/commissary).
- **Dispatch Board & Forward Lifecycle:**
  - `POST /api/dispatches` (`logistics`/`superadmin` only) assigns an `available` truck to a `released` supply order atomically, marking the supply order `dispatched`, the vehicle `on-delivery`, and notifying the branch.
  - `POST /api/dispatches/:id/status` enforces forward transitions (`assigned` → `loaded` → `in-transit` → `arrived`).
- **Scoped GPS Checkpoints & Digital POD:**
  - `POST /api/dispatches/:id/gps` (`logistics`/`superadmin` only) records `gpsSamples` with 30-day retention metadata; `GET /api/dispatches/:id/gps` restricts branch/GM reads to authorized branch(es).
  - `POST /api/dispatches/:id/pod` (`logistics`/`superadmin` only) records POD evidence on `arrived` dispatches without modifying stock; duplicate POD is rejected (`409`).
- **Branch Receipt Confirmation, Pro-rated Billing & Disputes:**
  - `POST /api/dispatches/:id/confirm-receipt` (`manager` on own branch or `superadmin` only; `logistics`/`commissary`/`gm`/`cashier` denied `403`): atomically posts `+receivedQty` into `stockBalances`/`stockMovements` (`reason: 'receipt'`), releases the vehicle back to `available`, creates a matched `billingDocuments` record (`invoice` or `internal-transfer` with integer half-up pro-rated goods charge + delivery fee), and opens a `deliveryDisputes` record if `receivedQty < sentQty`. Repeat confirmation returns `409` (no double stock posting).
  - `POST /api/delivery-disputes/:id/resolve` (`commissary`/`superadmin` only) resolves open disputes and optionally restores returned quantities to `centralStock`.
- **UI (`public/app.js`):**
  - Five-tab **Logistics** workspace (`Overview & Dispatch Board`, `Active Deliveries & POD`, `Fleet & Route Rates`, `GPS Tracking`, `Disputes & Billing`).
  - Branch receipt confirmation (`Confirm full receipt` / `Partial / exception`), matched delivery billing, and disputes in **Catalog & Stock**; dispute resolution in **Commissary**; matched supply/delivery billing documents in **Main Financials**.

## 3. Out of scope (deferred to Release 0.6+)

- **Release 0.6 (Main Financials):** Full multi-entity chart of accounts, manual expenses with missing-receipt review, petty cash, employee cash advances/liquidation, AP/AR ledger posting for `EXP-LP-...` and `INV-LOG-...`/`TRF-LOG-...`, period close, and controlled-entity consolidation.
- **Later:** Real GPS device webhooks, photo/signature Cloud Storage uploads, driver HR/KPIs.

## 4. Verification

- `tests/logistics.test.mjs` covers L1–L4 (integer pro-rating, role boundaries across logistics/branch/GM/commissary, full dispatch/GPS/POD/receipt happy path with duplicate POD & duplicate receipt protection, partial delivery with pro-rated billing & central dispute stock restoration, and Firestore emulator parity on `danao`).
- All 57 automated tests pass (`node --test tests/*.test.mjs`, including 5 Firebase emulator tests).
