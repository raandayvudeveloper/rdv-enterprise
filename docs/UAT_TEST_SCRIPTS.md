# RAAN DAY VU (RDV) Enterprise — Role-by-Role UAT Test Scripts Booklet

Use this UAT script booklet during local pilot verification and Staging acceptance testing before completing the 6 pre-go-live gates in **Operations & Reliability -> Readiness & Signoffs**.

> [!IMPORTANT]
> All demo accounts use local development password `RDV-demo-only`. Replace every demo credential before any Staging or Production launch.

---

## Script 1: Governance, Maker-Checker & RBAC Isolation (`admin`, `admin2`)
1. **Login (`admin`):** Open Governance -> request an entity change (e.g., update `Holdings` name or equity). Confirm status is `Pending` and the `Approve` button does **not** appear for the same requester (`admin`).
2. **Verify Second Superadmin (`admin2`):** Sign in as `admin2` -> Governance -> click `Approve`. Confirm entity update applies immediately and records an `entity.change.approved` entry in **Audit trail**.
3. **Privileged Step-Up MFA (`admin`):** Click `Request 6-digit Step-Up Code`, enter the generated code, click `Verify Code`, and confirm session timestamp displays `Step-up MFA Verified`.

## Script 2: Cafe POS Multi-Tender, Discounts & Shifts (`cashier`, `manager`)
1. **Cashier Online Sale & Discount (`cashier`):** Open **Cafe Operations -> POS Terminal** -> tap **Hot Americano** (`₱120.00`) -> select **Promo 10% (`promo-pct`)** -> confirm net total `₱108.00` -> click **Exact** -> click **Charge Cash**.
2. **Print Previews (`cashier`):** Click **Thermal Receipt** -> verify `NOT AN OFFICIAL RECEIPT · TAX NOT CONFIGURED`, toggle `58mm` / `80mm`, click **Print 58mm BT**, and close modal.
3. **Daily Close Breakdowns (`manager`):** Open **Cafe Operations -> Daily Close & Journal** -> inspect **Sales by payment method**, **Sales by item**, **Sales by cashier**, **Discounts applied**, and click **Print X-Read / Z-Read**.

## Script 3: Multi-Day Offline Tablet POS & 58mm Bluetooth Drill (`cashier`, `manager`)
1. **Prepare Offline Tablet (`cashier`):** In **POS Terminal**, click **Cache Signed Catalog** (`30-day` HMAC catalog stored in IndexedDB) -> click **Connect 58mm BT**.
2. **Offline Mode + Cold-Start Boot:** Switch to **Go Offline Mode**, ring 2–3 discounted cash sales, print receipts via **Print 58mm BT**, then sign out and verify **Continue in Offline POS Mode** appears on the Sign In screen and rings up cash sales without network connectivity.
3. **Reconnection Chunk Sync:** Sign back in online (`cashier`), click **Sync Queued Sales & Logs**, confirm queue clears to `0+0`, then verify as `manager` in **Daily Close & Journal -> Synced offline tablet logs**.

## Script 4: Commissary, Logistics & Main Financials (`commissary`, `logistics`, `finance`)
1. **Commissary Preproduction & Replenishment (`commissary`):** Complete a preproduction batch (verify BOM deducted once) and release a replenishment supply order to Ozamiz Main.
2. **Logistics POD & Billing (`logistics`, `manager`):** Dispatch supply order, submit digital POD photo/signature, confirm branch receipt as `manager`, and match invoice/transfer billing.
3. **Finance Ledgers, Assets & Bank Rec (`finance`, `admin`):** Post balanced GL journal, run recurring expense / monthly depreciation (`Dr 6100 / Cr 1500`), submit manual expense as `finance` and approve as `admin` (maker-checker), match bank statement lines 1:1, and run consolidated report (`Trial Balance: Balanced`).

## Script 5: Main HR & RDV People (`hr`, `employee`)
1. **HR Attendance & Payroll (`hr`, `admin`, `finance`):** Approve timesheets, preview payroll run, approve as `admin` (maker-checker), release payslips, and post GL accrual (`finance`).
2. **Self-Service & Print (`employee`):** Open **RDV People -> My Payslips** -> confirm only own employee payslips appear -> click **Print Payslip**.

## Script 6: Real Estate, Holdings, Capital & Investor Portal (`realestate`, `holdings`, `capital`, `investor`)
1. **Real Estate & Holdings (`realestate`, `holdings`):** Record construction CAPEX (`1500`) vs maintenance OPEX (`6100`), bill intercompany rent, declare Holdings dividends, and verify consolidated eliminations.
2. **Capital & Investor Isolation (`capital`, `investor`):** Publish an investor report snapshot (`capital`), verify `investor` opens **RDV Capital Investor Portal -> Published Reports**, clicks **Print Snapshot**, and sees only authorized holdings and 1-to-1 messages.

## Script 7: Customer Intelligence Strict Barrier & RDV Rewards (`marketing`, `customer`, non-marketing)
1. **Strict CRM Barrier:** Confirm `gm`, `manager`, `finance`, `hr`, `cashier`, and `investor` receive `403 Forbidden` (and `access.denied` audit entries) on all `/api/customer-intelligence/*` routes; only `marketing` and `superadmin` have CRM dashboard/export access.
2. **Customer Self-Service (`customer`):** Verify OTP phone flow (no Gov ID required), QR voucher generation, Digital Menu mobile pickup order into Cafe Open Tickets, and customer support inquiry resolution by `marketing`.

## Script 8: Final Pre-Go-Live Signoff Gate (`admin`, `admin2`)
1. Navigate to **Operations & Reliability -> Readiness & Signoffs** (`admin`).
2. Confirm all 4 automated checks (`GL Balance Check`, `Stock Ledger Parity`, `Outbox Dead-Letters`, `Tax & Statutory Audit`) report `PASS`.
3. Submit executed documentary evidence for all 6 gates (`corporate-entities`, `bir-tax`, `statutory-payroll`, `firebase-prod-security`, `migration-integrations`, `dpa-privacy`) as `admin`, then independently verify all 6 gates as `admin2` until **Go-Live Gate** transitions from `BLOCKED` to `ELIGIBLE FOR CONTROLLED LAUNCH`.
