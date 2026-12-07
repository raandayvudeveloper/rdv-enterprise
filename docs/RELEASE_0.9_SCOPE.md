# Release 0.9 scope: Capital Management & RDV Capital Investor Portal

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.9), `docs/BUSINESS_RULES.md` (Capital & investors), `docs/ACCEPTANCE_TESTS.md` (Capital gates), `docs/modules/03_capital.md`, `docs/modules/12_investor.md`, `docs/ui-references/03_Capital_Management_V1.0.pdf`, `docs/ui-references/12_Capital_Investor_Portal_V1.0.pdf`.

All investors, valuations, distributions, and reports in this release are SAMPLE / illustrative local development data.

## 1. Goal

Deliver **Capital Management** (separate connected module under Holdings — NOT a separate legal corporation) with one-investor/multiple-entity assignments, 30+ investor bulk import, dual Holdings equity + Finance cash verification, immutable report publication snapshots, compliance-gated opportunity bulletins, and confidential 1-to-1 replies, paired with the self-only **RDV Capital Investor Portal**.

## 2. In scope (implemented)

- **Capital Management (`src/capital.mjs`):**
  - Investor registry supporting single creation (`POST /api/capital/investors`) and validated bulk CSV/JSON import (`POST /api/capital/investors/import`, up to 100 records per batch with email deduplication).
  - Multi-entity investment assignment (`POST /api/capital/investments`) separating Holdings equity verification (`/verify-equity`, `superadmin` only) from Main Finance cash payment confirmation (`/verify-payment`, `finance`/`superadmin` only); assignments stay `pending-verification` and invisible to investors until both gates verify (`status: 'approved'`).
  - Immutable report snapshot drafting & maker-checker publication (`POST /api/capital/reports`, `/publish`), enforcing explicit `grantedInvestorIds` audience lists.
  - Targeted opportunity bulletins (`POST /api/capital/bulletins`, `/approve-publish` requiring Superadmin compliance approval + maker-checker) and confidential 1-to-1 inbox replies (`POST /api/capital/messages/:investorId/reply`).
- **RDV Capital Investor Portal (`/api/investor/*`, `investor` role only):**
  - Strictly scoped to the investor record matching the signed-in user (`inv-001` for demo `investor`), showing only `approved` holdings across entities, declared vs paid distributions, explicitly granted `published` report snapshots (`403` + `access.denied` on drafts or ungranted IDs), non-commitment interest expressions (`isCommitment: false`), and private 1-to-1 conversations (zero group threads, zero cross-investor leakage).
- **UI (`public/app.js`) & Verification (`tests/capital.test.mjs`):**
  - Five-tab **Capital Management** workspace and five-tab **RDV Capital Investor Portal** (zero inline styles).
  - 79 automated tests pass (`node --test tests/*.test.mjs`, including 9 Firebase emulator tests covering `K1`–`K4`).
  - Live browser walkthrough verified on `http://localhost:3000` across `capital`, `admin`, and `investor` with 0 console errors, 0 CSP violations, and 0 unexpected HTTP errors.

## 3. Out of scope (deferred to Release 0.10+)

- **Release 0.10:** Customer Intelligence (exclusively `marketing` + `superadmin`) and RDV Rewards consumer portal, OTP rate limits, QR redemption race protection, refund reversals, and cross-branch Finance settlement.
