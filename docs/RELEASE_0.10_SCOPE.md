# Release 0.10 scope: Customer Intelligence & RDV Rewards

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.10), `docs/BUSINESS_RULES.md` (Customer Intelligence & RDV Rewards), `docs/PERMISSIONS_MATRIX.md`, `docs/modules/04_customer.md`, `docs/modules/13_rewards.md`, `docs/ui-references/04_Customer_Intelligence_V1.0.pdf`, `docs/ui-references/13_RDV_Rewards_V1.0.pdf`.

All members, OTP codes, reward rules, and settlements in this release are SAMPLE / illustrative local development data.

## 1. Goal

Deliver **Customer Intelligence** strictly restricted to **Marketing** and **Superadmin** (`403` + `access.denied` for GM, branch managers, Finance, HR, cashier, and all other roles) alongside the customer self-service **RDV Rewards** portal, narrow zero-PII POS lookup/earn/redeem workflows, and zero-PII cross-branch settlements for Finance.

## 2. In scope (implemented)

- **Customer Intelligence (`src/loyalty.mjs`, `marketing` & `superadmin` ONLY):**
  - Dashboard (`GET /api/customer-intelligence/dashboard`) showing spending tiers (`Bronze`, `Silver`, `Gold`), RFM segments, masked phone/email contacts, branch breakdown, points ledger, fraud signals, and cross-branch settlements.
  - Versioned central loyalty policies (`POST /api/customer-intelligence/policies`, `/publish`) enforcing integer centavos/points/basis-point multipliers.
  - Promotional campaigns (`POST /api/customer-intelligence/campaigns`, `/activate`) automatically filtering out `marketingOptOut` and `deletionRequested` members.
  - Audited CRM exports (`GET /api/customer-intelligence/export?reason=...`) recording `crm.export.generated`.
- **POS & Finance Narrow Loyalty Integration (`src/loyalty.mjs`):**
  - Narrow cashier lookup (`POST /api/loyalty/checkout/lookup`) returning member code, initial label, tier, verification flag, balance, and active QR details with **zero** phone, email, age band, city, or spending history.
  - Idempotent POS points earn (`POST /api/loyalty/earn`, deterministic `earn__${saleId}`) requiring posted non-refunded sales and `verified === true`, plus velocity/high-points fraud signals.
  - Single-refund points reversal (`POST /api/loyalty/reverse/:saleId`, deterministic `rev-earn__${saleId}`) clamping balance >= 0 and logging `refund_shortfall` fraud signals if redeemed prior to refund.
  - Atomic single-use QR voucher redemption (`POST /api/loyalty/checkout/redeem`) preventing concurrent overspend and token replay (`409`), writing zero-PII `loyaltySettlements` (`GET /api/loyalty/settlements`, `POST .../settle`).
- **RDV Rewards Customer Portal (`/api/rewards/*`, `customer` self-only):**
  - Membership card (`GET /api/rewards/me`) explicitly confirming `govIdRequired: false` alongside points activity, reward catalog, and active campaigns.
  - Rate-limited SMS/demo OTP (`POST /api/rewards/otp/request` max 3/10m -> `429`, `POST /api/rewards/otp/verify` replay -> `409`), 5-minute single-use QR voucher issuance (`POST /api/rewards/qr`), and independent privacy/opt-out/deletion controls (`POST /api/rewards/privacy`).
- **UI (`public/app.js`) & Verification (`tests/customer-rewards.test.mjs`):**
  - Five-tab **Customer Intelligence** and five-tab **RDV Rewards** workspaces, narrow POS member/QR lookup bar, and zero-PII Finance AP/AR cross-branch loyalty settlements table (zero inline HTML `style` attributes).
  - 86 automated tests pass (`node --test tests/*.test.mjs`, including 10 Firebase emulator tests covering `CR0`–`CR6`).
  - Live browser walkthrough verified on `http://localhost:3000` across `marketing`, `customer`, `cashier`, and `finance` (50/50 requests succeeded, 0 console errors, 0 CSP violations, 0 HTTP >= 400 errors).

## 3. Out of scope (deferred to Release 1.0+ & Production Signoff)

- Live SMS gateway delivery, physical camera QR scanner hardware, BIR receipt accreditation, and production Firebase security rules/deployment (addressed under Release 1.0 readiness gates and explicit pre-production signoff).
