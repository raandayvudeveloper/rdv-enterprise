# RDV Enterprise — Staging & Pre-Production Deploy Runbook

> [!CAUTION]
> **DO NOT** run this deployment against `RDV-demo-only` demo credentials or connect live ERPNext / Loyverse / BIR / SMS systems without explicit signoff in **Operations & Reliability -> Readiness & Signoffs** (`0/6` gates signed locally).

## 1. Prerequisites Before Leaving Localhost
1. Provision a dedicated **Staging** GCP / Firebase project (completely separate from any future Production project; zero shared secrets, service accounts, or buckets).
2. Enable **Firebase Authentication** (Email/Password + mandatory TOTP/SMS MFA for privileged roles: `superadmin`, `finance`, `hr`, `holdings`, `capital`, `marketing`) and **Cloud Firestore** in the Staging region (e.g. `asia-southeast1`).
3. Provision a **private Cloud Storage bucket** (public access prevention enforced) for receipts, PODs, attendance photos, and the Private Attachments Vault.
4. Implement the sanctioned cloud auth/storage wiring in `src/store.mjs` and `src/server.mjs` (the checked-in starter intentionally refuses non-loopback / non-demo modes until explicit cloud cutover approval).

## 2. Cloud Run Backend & Secret Manager Checklist
- Store signing keys (offline snapshot HMAC secret, session pepper, Cloud Storage bucket name) in **Google Secret Manager** — never bake secrets into `Dockerfile`, `firebase.staging.json.template`, or git.
- Update `ALLOWED_ORIGINS` / host allowlist in server configuration to permit only the verified Staging Firebase Hosting origin (`https://<staging-project>.web.app`).
- Build and deploy the container using `Dockerfile` (non-root `rdv` user, `PORT=8080`, `/api/config` healthcheck).

## 3. Firebase Hosting, Rules & Indexes Blueprint (`firebase.staging.json.template`)
1. Copy `firebase.staging.json.template` to a temporary Staging-only `firebase.staging.json` when deploying (keep local `firebase.json` pinned to `demo-rdv-enterprise` emulators).
2. Deploy strict deny-all client rules (`firestore.rules`) and composite indexes (`firestore.indexes.json`) first so direct client reads/writes remain blocked (`403`).
3. Deploy Hosting (`public/` PWA shell + `/api/**` rewrite to Cloud Run `rdv-enterprise-staging` + strict CSP/security headers).

## 4. Mandatory Verification Before Opening Staging UAT
- [ ] Run `npm run verify:readiness` (6/6 static, CSP, OpenAPI 3.1, Firestore rules/indexes, dry-run, and PWA checks pass).
- [ ] Run `npm test` (`134/134` local + loopback emulator tests pass).
- [ ] Confirm Staging `/api/ops/readiness` diagnostics pass (`glBalanced`, `stockLedgerBalanced`, `zeroDeadLetters`, `complianceAudited`).
- [ ] Complete all 6 human two-person maker-checker signoffs in **Operations & Reliability -> Readiness & Signoffs** before any **Production** promotion.
