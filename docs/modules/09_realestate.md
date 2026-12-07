# Real Estate

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 09_Real_Estate (V1.0 PDFs in ../ui-references).

**Scope:** Properties, acquisitions, valuation, construction milestones/timeline/budgets, materials, contractors, permits, leases, rent, collections, maintenance, HR/Finance.

**Access:** Authorized property staff and executives.

**Acceptance gates:** Separate capital expenditure from operating expenses; intercompany rent and controlled consolidation.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
