# Logistics

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 08_Logistics (V1.0 PDFs in ../ui-references).

**Scope:** Incoming supply orders, available trucks, route assignment, driver/helper, manifest, GPS, ETA, POD, receiving discrepancy, rates/costs, HR/Finance.

**Access:** Logistics roles, assigned driver/receiver.

**Acceptance gates:** No duplicate receipt, partial delivery, confirmation and applicable settlement; GPS retention and scoped access.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
