# Brand & Franchising

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 01_Brand_and_Franchising (V1.0 PDFs in ../ui-references).

**Scope:** Entity/branch registry, network performance, agreements, versioned royalty matrix, beneficiary splits, bulk changes, centralized menu/price policy, compliance oversight.

**Access:** Superadmin; authorized central roles only for explicitly delegated operations.

**Acceptance gates:** Effective-dated policy preview and approval; no changes to historical reports; branch ownership independent of rate.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
