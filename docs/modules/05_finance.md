# Main Financials

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 05_Main_Financials (V1.0 PDFs in ../ui-references).

**Scope:** Separate entity ledger, central/local/external modes, manual income and expenses, optional receipts, AP/AR, petty cash, advances, reimbursement, assets/loans, bank reconciliation, budgets, forecast, reports and consolidation.

**Access:** Finance and explicitly authorized entity roles.

**Acceptance gates:** Balanced journal, approval, period lock, no-receipt reason, proper tax treatment, no duplicate posting; controlled entities only consolidated.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
