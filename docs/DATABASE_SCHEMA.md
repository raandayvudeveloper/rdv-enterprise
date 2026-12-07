# Firestore planned logical data model

V0.1 actual top-level collections: accounts, branches, entities, royaltyVersions, audit (demo JSON uses same names). In emulator, seeded documents use id field. No production migration exists. Next releases migrate to explicit tenant/entity scopes and versioned schemas. Proposed paths below are design, not deployed collections or indexes.

| Collection/path | Key fields and invariant |
|---|---|
| tenants/{id}, entities/{id}, branches/{id} | legal operator, tenantId, status, branch code, separate module grants; unconfirmed not guessed |
| users/{uid}, grants/{id} | active, roles, allowed tenant/entity/branch, capability, effective/expiry; private identity fields separately |
| ownershipVersions/{id} | issuer, owner, basis points, share class, rights, dates, approval |
| royaltyPolicies/{id}/versions/{id} | branch, gross base, beneficiary allocation lines, effective dates, collection route; approved immutable |
| items/{id}, recipes/{id}/versions/{id}, priceVersions/{id} | component SKU, base unit integer scale, sourcing, BOM quantity, station, price minor units, effective dates, approvals |
| stockBalances/{entity_branch_sku} | integer usable/reserved quantities; derived from ledger; server only |
| inventoryEvents/{id}, counts/{id}, wasteReports/{id} | delta, unit, event source, reference, evidence, actor, time; count is evidence not edit |
| purchaseRequests/{id}, supplyOrders/{id}, deliveries/{id} | scope, approval/status, versioned lines subcollection, ETA, receipt/POD references |
| vehicles/{id}, dispatches/{id}, gpsSamples/{id} | scope, availability, assignments, status, retention/time partition |
| orders/{id}/lines/{id}, payments/{id}, shifts/{id}, prepEvents/{id} | terminal, branch, recipe/price version, integer amount, timestamps, immutable event refs |
| employees/{id}, employment/{id}, assignments/{id} | identity, employer, department, dates; restricted private fields |
| punches/{id}, schedules/{id}, timesheets/{id}, payrollRuns/{id}/lines/{id} | employer, employee, time, evidence, approval, locked totals, payment links |
| kpiTemplates/{id}/versions/{id}, kpiAssignments/{id}, evaluations/{id} | weight bps sum 10000, target, direction, effective date, publication, source evidence |
| accountsChart/{id}, journals/{id}/lines/{id}, accountingPeriods/{id} | entity, currency, debit/credit integer minor units, balanced posted entries, lock |
| expenses/{id}, invoices/{id}, settlements/{id}, cashAdvances/{id}, assets/{id}, budgets/{id} | entity, cost center, attachment refs, approval, payment/ledger refs |
| properties/{id}, projects/{id}, leases/{id}, workOrders/{id} | legal owner, tenant, milestone, cost and contractual references |
| investors/{id}, investments/{id}, distributions/{id}, publishedReports/{id}, reportGrants/{id} | owner UID, issuer, equity record, verified contribution, declared/paid, authorized snapshot |
| bulletins/{id}, conversations/{id}/messages/{id} | audience grants, approval, participant ACL, immutable published version, private replies |
| customers/{uid}, customerProfilesPrivate/{uid}, loyaltyPolicies/{id}/versions/{id} | verification, consent, profile separation, effective rules |
| pointsEvents/{id}, pointsBalances/{uid}, redemptions/{id}, campaigns/{id} | integer scaled points, issuer/redeemer, funding, order ref, expiry, version, status |
| attachments/{id}, notifications/{id}, auditEvents/{id}, idempotency/{id}, outbox/{id} | scope, ACL, object key, timestamps, actor, request hash, event processing status |

All money PHP centavos as safe integers (or validated wider representation where needed); quantities integer smallest defined unit (e.g. grams, pieces), conversion exact. Store timestamps UTC server-side plus business date Asia/Manila. Avoid exposing restricted PII in public projections or custom claims. Use immutable IDs, schema version, createdAt/by, updatedAt/by for mutable master records. Explicit state machines and reversal links. Firestore transactions retry; reserve unique command IDs and validate payload hash to prevent replays. Scope documents and queries; indexes follow approved queries. Retention and backups per approved data policy. No direct-client ledger writes.
