# Cafe Operations

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 10A_Cafe_Back_Office; 10B_Cafe_POS; 10C_Cafe_Service_Displays; 10D_Cafe_HR_and_Financials; 10E_Cafe_Menu_and_Customer (V1.0 PDFs in ../ui-references).

**Scope:** Loyverse reports, touch POS, KDS/BDS/expediter/customer payment and order displays, table/waitlist, menu/BOM read-only for branches, inventory evidence and requests, delivery receiving, HR/finance, offline hub, quality/maintenance, menu engineering, forecasting, QR/kiosk/web/app ordering, delivery platforms, scheduling, digital menu.

**Access:** Superadmin, GM, branch manager, cashier, kitchen/bar station grants; no Customer Intelligence console.

**Acceptance gates:** GM compares assigned stores; manager own branch only. Central menu/price/BOM/stock controls. Camera clock in/out POS/KDS/BDS. Sale consumption idempotent, approved local purchase, cash reconciliation.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
