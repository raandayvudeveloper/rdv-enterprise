# Release 0.7 scope: Main HR, payroll modes, schedules, camera attendance, KPI versioning and RDV People

Status: IMPLEMENTED on the local demo store and Firestore emulator (`demo-rdv-enterprise`).

Sources: `docs/DEVELOPMENT_ROADMAP.md` (0.7), `docs/BUSINESS_RULES.md` (HR, legal employers, camera attendance, KPI sync, employee portal), `docs/ACCEPTANCE_TESTS.md` (HR gates), `docs/modules/06_hr.md`, `docs/modules/11_people.md`, `docs/ui-references/06_Main_HR_V1.0.pdf`, `docs/ui-references/11_RDV_People_V1.0.pdf`, `docs/ui-references/10D_Cafe_HR_and_Financials_V1.0.pdf`.

All numbers, employees, and statutory deduction tables in this release are SAMPLE / illustrative local development data (`statutoryStatus: 'illustrative-not-configured'`).

## 1. Goal

Deliver the shared Main HR and RDV People employee self-service engines across separate legal employers (`central`, `franchise-managed`, and `external` payroll modes configurable independently of ownership and finance modes), camera-enabled kiosk attendance without default facial recognition, rendered vs approved timesheets, versioned central KPI templates with frozen history, and Main Financials payroll GL integration.

## 2. In scope (implemented)

- **Employer Registry, Policies & Employee Directory (`src/hr.mjs`):**
  - Separate per-entity `hrPolicies` (`central`, `franchise-managed`, `external`; `full` vs `summary-only` head office visibility; camera policy with `faceRecognitionDefault: false` and 30-day retention). Editable by `superadmin` only (`POST /api/hr/policies/:entityId`).
  - Sample employee directory separating `employerEntityId` from `workplaceType`/`workplaceId`, with salted/hashed PINs (`pinHash` never returned) and automatic salary masking for head office when `headOfficeSharing === 'summary-only'`.
- **Weekly Schedules, Camera Attendance Kiosk & Audited Corrections:**
  - Weekly shift schedules (`GET/POST /api/hr/schedules`) supporting unpaid breaks and overnight shifts (`computeShiftMinutes`, `computeRenderedMinutes`).
  - Camera attendance kiosk (`POST /api/hr/punches`) requiring PIN verification and captured photo evidence (or fallback reason when camera unavailable), enforcing `faceRecognitionUsed: false`, immutable raw punches, and access-scoped photo retrieval (`GET /api/hr/punches/:id/photo`, audited `hr.punch.photo.viewed`).
  - Audited attendance corrections (`POST /api/hr/corrections`, `approve`/`reject`) and leave/overtime requests (`POST /api/hr/requests`, `decide`) with maker-checker separation (`submitter !== approver`).
- **Timesheets (Rendered vs Approved Hours) & Employer-Scoped Payroll:**
  - `POST /api/hr/timesheets/build` computes `scheduledMinutes` and actual `renderedMinutes` (net of breaks and approved corrections) while leaving `approvedRegularMinutes: null` until explicit approval (`POST /api/hr/timesheets/:id/approve`).
  - `POST /api/hr/payroll-runs` creates whole-centavo payroll batches with duplicate run protection (`409`), maker-checker approval, payslip release (`status: 'released'`), and Main Financials accrual posting (`POST /api/hr/payroll-runs/:id/post-finance` -> `gl-pay__<runId>`: Debit `6100` / Credit `2100`, honoring entity period locks).
  - Privacy boundaries: `franchise-managed` batches expose summary-only aggregates to head office HR/Finance and do not auto-post to group GL; `external` employers block duplicate internal RDV runs and accept reporting-only summaries (`POST /api/hr/external-payroll-reports`).
- **Versioned Central KPI Templates & Frozen Historical Evaluations:**
  - `GET/POST /api/hr/kpi/templates` & `publish` support future-effective role KPI templates with integer basis-point weights summing to `10000`.
  - Publishing template v2 automatically applies to new evaluations on/after `effectiveDate` while published historical evaluations remain frozen snapshots (`immutableSnapshot: true`, `noAutomaticPayrollPenalty: true`). Missing measures flag `hasPendingReview: true` instead of zero.
- **RDV People Self-Service Portal (`/api/people/*`):**
  - Strictly scoped to the authenticated user's own linked employee record: own schedule, own punches, rendered vs approved timesheets, submitted requests/corrections, **published** KPIs ONLY (drafts hidden; supports `acknowledge` & `request-review`), and **released** payslips ONLY.
- **UI (`public/app.js`, `public/style.css`):**
  - Six-tab **Main HR** workspace (`Overview & Policies`, `Directory & Schedules`, `Attendance & Kiosk`, `Timesheets & Requests`, `Payroll & Finance Link`, `KPI Templates & Reviews`).
  - Five-tab **RDV People** employee portal (`My Dashboard`, `My KPIs`, `My Attendance & Schedule`, `My Hours & Requests`, `My Payslips`).
  - Branch-scoped **Attendance Kiosk** tab added to **Cafe Operations**.

## 3. Out of scope (deferred to Release 0.8+)

- **Statutory Philippine tables:** Real SSS / PhilHealth / Pag-IBIG / BIR withholding tax brackets and bank payment file exports.
- **Release 0.8 (Real Estate & Holdings):** Property/lease/project/work-order workflows and Holdings corporate governance/ownership approvals.
- **Later:** Real Cloud Storage photo uploads, automated demand-based staffing solver, offline kiosk queue sync worker.

## 4. Verification

- `tests/hr.test.mjs` covers unit helpers and `H1`–`H6` (overnight/break calculation, camera photo scoping, immutable raw punches, maker-checker corrections/approvals, rendered vs approved timesheets, central vs franchise summary-only vs external payroll + GL accrual, KPI v2 sync with v1 frozen history, RDV People self-only isolation, Customer Intelligence boundary, and live Firestore emulator parity).
- All 69 automated tests pass (`node --test tests/*.test.mjs`, including 7 Firebase emulator tests). Static CSP check confirms zero inline `style="..."` HTML attributes in `public/app.js` and `public/index.html`.
- Live browser walkthrough verified on `http://localhost:3000` across `hr`, `admin`, `employee`, and `manager` accounts with **0 console errors, 0 CSP violations, and 0 unexpected HTTP errors**:
  - `hr`: inspected all 6 **Main HR** tabs (`Overview & Policies`, `Directory & Schedules`, `Attendance & Kiosk`, `Timesheets & Requests`, `Payroll & Finance Link`, `KPI Templates & Reviews`); confirmed Customer Intelligence excluded from sidebar, summary-only salary masking on `principal`, PIN hashes hidden, HR policy update form restricted to Superadmin, and recorded a kiosk `clock-in` punch for `EMP-001`.
  - `admin`: confirmed Superadmin sees the `"Update employer HR & payroll mode (Superadmin)"` policy configuration form.
  - `employee`: confirmed sidebar limited strictly to `Overview` and `RDV People`; inspected all 5 **RDV People** tabs; confirmed `EMP-001` sees only own schedule/punches, hidden draft KPIs/unreleased payslips, and submitted a `leave` request (`201`).
  - `manager`: confirmed **Main HR** and **Customer Intelligence** hidden; opened **Cafe Operations** -> `Attendance Kiosk`, verified Ozamiz Main employee scoping (`EMP-005`/`EMP-006`), and submitted a branch `clock-in` punch for `EMP-005` (`faceRecognitionUsed: false`).
