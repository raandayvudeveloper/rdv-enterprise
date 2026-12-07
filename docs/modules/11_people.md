# RDV People

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 11_RDV_People (V1.0 PDFs in ../ui-references).

**Scope:** Mobile self-service personal KPIs, attendance, schedules, rendered and approved hours, payslips, requests and notifications.

**Access:** Employee, own identity only.

**Acceptance gates:** Own records only; published evaluations and released payslips; correction requests audited.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
