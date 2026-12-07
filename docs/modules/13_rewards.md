# RDV Rewards

**Status:** Planned except V0.1 foundation features listed in README.

**UI references:** 13_RDV_Rewards (V1.0 PDFs in ../ui-references).

**Scope:** Mobile membership, OTP, QR, tiers, points, rewards, vouchers, orders/history, branch choice, support, notifications.

**Access:** Customer, own identity only.

**Acceptance gates:** Verified member eligibility, safe redemption, refund reversal, opt-out, no mandatory ID default; no CRM access.

Before coding: read AGENTS.md, BUSINESS_RULES, data model, API specification and acceptance tests. Establish command/query contracts and scope checks, then implement a tested vertical slice. Use shared engines, not independent duplicate ledgers or identity records. Do not connect to production.
