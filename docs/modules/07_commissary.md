# Commissary

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 07_Commissary (V1.0 PDFs in ../ui-references).

**Scope:** Central item/supplier master, costs and selling prices, stock health/usage across branches, production, batches, central replenishment release, invoices/transfers, supply compliance, procurement, HR/Finance.

**Access:** Commissary personnel scoped and Superadmin.

**Acceptance gates:** BOM-driven deductions, exclusive sourcing, stock evidence approvals, lead time/inbound checks, discrepancy case management.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
