# Release 0.8 scope: Real Estate & Holdings

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.8), `docs/BUSINESS_RULES.md` (ownership, capital, Real Estate, consolidation), `docs/ACCEPTANCE_TESTS.md`, `docs/modules/09_realestate.md`, `docs/modules/02_holdings.md`, `docs/ui-references/09_Real_Estate_V1.0.pdf`, `docs/ui-references/02_Holdings_V1.0.pdf`.

All properties, projects, loans, valuations, and dividends in this release are SAMPLE / illustrative local development data.

## 1. Goal

Deliver the 100%-Holdings-owned **Real Estate** entity workspace (portfolio, acquisitions, construction CAPEX separation, leases/rent billing, maintenance OPEX, and permits) and upgrade **Holdings** into an executive corporate governance, branch-operator mapping, shareholder cap table, capital allocation, dividend elimination, and group performance workspace connected to **Main Financials**.

## 2. In scope (implemented)

- **Main Financials Dividend Elimination (`src/finance.mjs`):**
  - Added COA account `4210` (`Internal dividend income`) and extended `computeConsolidation` to eliminate both reciprocal intercompany revenue/expense (`4200`/`6200`) and internal controlled-subsidiary dividends (`4210`).
- **Real Estate (`src/realestate.mjs`):**
  - Sample portfolio (`RE-001`..`RE-004`), acquisition pipeline (`ACQ-001`..`ACQ-002`) with maker-checker approval (`noCommitmentMade: true` until approved), construction project (`PRJ-001`) with milestone tracking, and permit/document vault.
  - Certified contractor progress billing (`POST /api/realestate/claims`, `approve`, `post-capex`) with whole-centavo retention withholding posting exclusively to CAPEX (`1500` Property & fleet vs `2000` AP) and never OPEX.
  - Lease register (`LS-001` intercompany Logistics rent, `LS-002` external tenant) separating security deposits from rental income, idempotent accrual rent billing (`POST /api/realestate/rent-invoices`), counterparty `6200` expense mirroring, and cash collection (`collect`) settling AR without duplicate revenue.
  - Maintenance work orders routing actual repair costs to `financeExpenses` under `6100` OPEX.
- **Holdings (`src/holdings.mjs`):**
  - Authoritative ownership overview confirming 100% `logistics` and `realestate` while leaving unconfirmed stakes unset until two-person governance approval.
  - Ten-branch operator & equity mapping queue (`POST /api/holdings/branch-operators/:branchId/request` + `decide`) requiring maker-checker approval and staying strictly independent of Brand & Franchising royalties.
  - Authoritative shareholder cap table enforcing confirmed total `<= 10000` bps (`100%`), capital allocation requests (`equity` / `intercompany-loan`) with two-person approval and Finance GL disbursement (not OPEX), intercompany loan register, and indicative valuations (`glImpact: 'none'`).
  - Dividend declarations (`POST /api/holdings/dividends`, verifying confirmed ownership stake) and separate cash settlement (`receive`, preventing duplicate income and eliminating controlled dividends in Group Consolidation).
- **UI (`public/app.js`) & Verification (`tests/realestate-holdings.test.mjs`):**
  - Five-tab **Real Estate** workspace and five-tab **Holdings** workspace (zero inline styles).
  - 75 automated tests pass (`node --test tests/*.test.mjs`, including 8 Firebase emulator tests covering `RH1`–`RH5`).
  - Live browser walkthrough verified on `http://localhost:3000` across `realestate` and `admin` with 0 console errors, 0 CSP violations, and 0 unexpected HTTP errors.

## 3. Out of scope (deferred to Release 0.9+)

- **Release 0.9:** RDV Capital investor registry, 30+ import, dual equity/payment verification, report grant snapshots, targeted bulletins, and RDV Capital Investor Portal.
- **Release 0.10:** Customer Intelligence (Marketing & Superadmin only) and RDV Rewards portal.
