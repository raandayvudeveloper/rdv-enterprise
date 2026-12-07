# Release sequence and gates

0.1 local foundation (included): login, launcher, scoped branches, royalty versions/audit, read-only ownership. Next complete production-grade core on emulator: persistent grants, entity CRUD and approvals, auth/token validation, tests, no cloud deploy.
0.2 central catalog/brand governance + inventory/finance transaction primitives; versioned BOM/price/royalty and approvals.
0.3 pilot POS + service displays + offline replay, sale-linked inventory and accounting primitives; test 10 Americanos end-to-end.
0.4 Commissary, stock evidence, local procurement and compliance cases.
0.5 Logistics, replenishment dispatch, receipt, invoice/transfer and reconciliation.
0.6 Main Finance and departmental workspaces; trial balance, AP/AR, reporting, intercompany consolidation.
0.7 Main HR, payroll modes, schedules, camera attendance, KPI versioning, RDV People.
0.8 Real Estate, Holdings.
0.9 RDV Capital management and private investor portal.
0.10 Customer Intelligence and RDV Rewards, campaigns and cross-branch settlement.
1.0 validated production release after staged pilot, security, accounting/payroll/POS regulatory validation and restore drills; independently validate all integrations.

For each release: write scope and acceptance tests, implement a vertical slice, run tests/emulator, inspect UI, document migration and rollback, review before moving on. Initial app is not all modules; build incrementally. No production deployment without explicit approval.
