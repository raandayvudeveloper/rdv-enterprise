# Permission policy (target; V0.1 only enforces implemented endpoints)

Use explicit capability grants with legal entity, branch, department, record owner and field-level scopes; default deny. Central roles may have separate grants. Never accept a client role or tenant ID as authority. For independent franchises, contractual and privacy boundaries still apply to head office. All private portals require ownership checks on each read, even guessed IDs and files.

| Role | Allowed by default | Explicit denials |
|---|---|---|
| Superadmin | Enterprise configuration and authorized strategic controls | No automatic bypass of legal/privacy limits; maker-checker where required |
| Marketing | Customer Intelligence, segmentation, authorized campaign and loyalty configuration | Finance/HR/investor records, raw stock changes |
| GM | Authorized store comparisons and operational reports; scoped HR/finance | Customer Intelligence; menu/price/BOM/stock balance edits |
| Branch manager | Assigned branch only, counts, receiving, requests, HR/expenses as granted | Other branches/comparison; Customer Intelligence; menu/price/BOM/stock edits |
| Cashier | Assigned terminal sales, own shift, narrow member lookup/redeem, attendance | Customer Intelligence, customer export, master data edits |
| Kitchen/bar | Station tickets, preparation events, attendance | Cashier payments, customer identity, payroll |
| Commissary | Authorized supply master, stock ledger operations, replenishment, approvals | Retail price edit unless separate central grant; Customer Intelligence |
| Logistics | Assigned dispatch/fleet/POD, scoped HR/expenses | Stock master changes, other unrelated entity records |
| Finance | Authorized entity accounting, settlements, approvals | Customer Intelligence console, unrelated franchise books |
| HR | Scoped employer/employee/payroll, KPI templates as authorized | Customer Intelligence; unrelated employer private records |
| Real Estate | Assigned property/lease/project, HR/finance workspace | Other entities unless granted |
| Capital staff | Assigned investor records, publication/inbox | Other private HR/customer records |
| Employee | Own published KPI, attendance, schedule, hours, payslip, requests | Other employees |
| Investor | Own assigned holdings, reports, private replies | Other investors, unpublished ledgers |
| Customer | Own profile/orders/rewards/support | Other customers; loyalty policy editing |

V0.1 roles are intentionally simplified, one role per demo account, hardcoded branch assignments. Production multi-role grants, role management, access expiry, delegated administration, row/field controls, approvals, MFA and revoked sessions are implementation tasks. Test API denial independently of UI hiding. Audit failed/privileged attempts and export permissions. Finance can access narrow reward settlement without CRM access.
