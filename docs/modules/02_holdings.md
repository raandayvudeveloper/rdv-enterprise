# Holdings

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 02_Holdings (V1.0 PDFs in ../ui-references).

**Scope:** Entity ownership, capital allocation, valuations, dividends, shareholder register, intercompany funding, governance, group performance; link to Capital management; own HR and Finance workspace.

**Access:** Authorized executives; delegated entity workspace permissions.

**Acceptance gates:** 100% Logistics and Real Estate; other stakes unconfirmed. One authoritative equity register, approved history, no double counting.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
