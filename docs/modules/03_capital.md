# Capital Management

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 03_Capital_Management (V1.0 PDFs in ../ui-references).

**Scope:** Investor registry, bulk import, profiles/demographics, investment assignments, payment verification, publication, targeted opportunity bulletin, confidential inbox.

**Access:** Superadmin and assigned Capital staff; not new legal corporation.

**Acceptance gates:** One investor many investments; Holdings verifies equity, Finance verifies funds; private replies and approved publication only.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
