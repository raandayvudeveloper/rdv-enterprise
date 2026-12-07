# Customer Intelligence

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 04_Customer_Intelligence (V1.0 PDFs in ../ui-references).

**Scope:** CRM registry, age/city and spending segments, RFM, verification, loyalty tiers/rules, campaigns, points ledger, fraud, cross-branch settlement.

**Access:** Marketing and Superadmin exclusively.

**Acceptance gates:** Only Marketing and Superadmin access console, APIs and exports. Versioned rules; limited checkout lookup separate.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
