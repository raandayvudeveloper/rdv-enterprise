# API specification

## Implemented V0.1
GET /api/config (mode), POST /api/login {account,password}, POST /api/logout, GET /api/me (scoped roles/modules), GET /api/modules/:id (authorized shell), GET /api/branches (scoped store list), GET /api/entities (superadmin), GET/POST /api/royalties (superadmin), GET /api/audit (superadmin). POST royalty body: branchIds[], principalBps, holdingsBps, effectiveDate YYYY-MM-DD, reason; local version only, no legal approval. HTTP session cookie, same-origin writes, localhost only. Tests cover selected endpoints. Do not treat this as public production API.

## Planned command/query contracts
Use `/api/v1/` namespace when expanding. Authenticated actor derived on server. Commands include idempotencyKey, requested scope and reason where needed; server validates grant, workflow state, effective version and request hash. Return resource id/version/status, 401 unauthenticated, 403 denied, 409 conflicts, 422 validation, retryable error marker; never leak existence of unauthorized records. Cursor pagination and server-side filter allowlists; no unrestricted export. Financial amounts integer minor units.

| Domain | Planned endpoints (representative) | Preconditions |
|---|---|---|
| Core | entities, branches, grants, approvals, audit | authorization; scope; version |
| Brand | royalty-policies/:id/versions, publish, preview, settlements | agreement and effective date approval |
| Catalog | items, recipe-versions, price-versions, publish | central permission, validate BOM and units |
| POS | orders, orders/:id/complete, void, refund, shifts/close | terminal scope, price/recipe version, payment and idempotency |
| Displays | station-tickets, prep-events, fulfillment | station/device grant, state transitions |
| Inventory | stock/read, counts/submit, waste/submit, adjustments/approve | evidence vs ledger write separate |
| Procurement | requests, replenishment/preview, supply-orders/release, receiving/confirm | SKU policy, approved supplier, quantities, inbound dedup |
| Logistics | dispatches/assign, status, gps, proof-of-delivery | fleet/route scope and receiving handoff |
| HR | punches, schedules, timesheets/approve, payroll-runs, kpi-versions/publish | employer scope, approver, historical freeze |
| Finance | expenses, income, journal/post, cash-advances/liquidate, reconciliation, reports | maker-checker, balanced posting, open period |
| Real Estate | properties, projects, leases, billing, maintenance | legal owner, approvals |
| Holdings | ownership-versions, investments, dividend-declarations, consolidation | approved registry and accounting boundary |
| Capital | investors/import, investment-assignments, report-grants/publish, bulletins, private-messages | issuer verification, audience ACL, compliance |
| Customer | members/verify, policy-versions/publish, points/earn, redeem, reverse, settlements | verified member, eligible settled order, central rules, replay protection |

Outbox events: order.completed, inventory.consumed, replenishment.proposed/released, dispatch.assigned, delivery.confirmed, expense.approved, journal.posted, payroll.approved, kpi.published, investor.report.published, bulletin.published, loyalty.earned/redeemed/reversed. Event fields id, aggregateId, version, tenant/entity/branch, timestamp, correlationId; consumers deduplicate. Use retries/dead-letter/reconciliation; avoid external calls in database transaction. Provide OpenAPI contract and tests before each domain implementation.
