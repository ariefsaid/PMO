# Plan: vendor bill job roles (migration 2818)

Spec: `docs/specs/vendor-bill-job-roles.spec.md`. Branch `feat/1128-vendor-bill-roles`. Money path, ships alone.

## Design
- `actor_bill_job_role()`: once-per-query answer: `buyer` (only while `purchase_order_settings.order_job_roles` names the buyer, via `actor_may_order_purchases`), `equipment_officer`, else null. Active, non-light members only.
- `actor_bill_purchase_scope(purchase)`: per-call helper for the bill functions: a buyer in the audience reads any purchase of the organisation, an officer a rental one.
- Read rules: purchases keep the existing ordering-audience arm and gain an officer-on-rental arm; bills gain a buyer arm and an officer-on-rental arm; the masked purchase view gains the officer arm. Job-role tests are `(select ...)` initplans; only the rental lookup is per row, as a hashed subplan.
- `create_procurement_invoice`: the officer arm (rental, prices shown) added to the existing role test; `get_bill_match`: the same scope plus prices shown.
- `built_in_role_capabilities`: `('equipment_officer','sees_prices')`, a money-visibility change for every organisation (FR-VBJR-005).
- UI mirror: `policy.ts` (billMatch view, procurementInvoice view/create), `ProcurementDetails.tsx`, `firstDocument.ts` (`canInvoice`, `canRequest`), `builtInRoles.ts`.
- Not changed: bill and receipt line recording, exception approval and its author guard, payments.

## Traceability (each AC has one owning layer)
| AC | Owner | Test |
|---|---|---|
| AC-VBJR-001 | pgTAP | `supabase/tests/vendor_bill_job_roles.test.sql` (officer reads match) + vitest `src/auth/policy.test.ts` (UX gate) |
| AC-VBJR-002 | pgTAP | same file (officer records a rental bill; buyer refused); browser `e2e/AC-VBJR-002-vendor-bill-job-roles.spec.ts` (officer records it on screen); vitest `pages/procurement/firstDocument.test.ts` and `ProcurementDetails.buyer.test.tsx` (record menu) |
| AC-VBJR-003 | pgTAP | same file (officer and buyer cannot approve or pay; author promoted to Finance cannot approve) |
| AC-VBJR-004 | pgTAP | same file (buyer in the audience reads match, bill, purchase); browser spec (buyer opens the bill and match); vitest `ProcurementDetails.buyer.test.tsx` |
| AC-VBJR-005 | pgTAP | same file (non-rental purchase, bill and match refused to the officer; buyer outside the audience; other organisation; unrelated engineer) |
| AC-VBJR-006 | pgTAP | same file (prices hidden: officer and buyer shown prices, supervisor and storekeeper not, officer runs bill match, bill entry and rental check); parity `builtInRoles.test.ts`, `1200_builtin_role_catalogue.test.sql`; browser spec second case (hide-prices ON) |
| AC-VBJR-007 | pgTAP | same file (EXPLAIN shows initplan and no per-row function) |

Pins changed on purpose: `2700_hide_prices_db_gate` (policy hash; officer grant withdrawn inside its rolled-back test), `roles_that_decide_purchasing` (a buyer named as an ordering role reads the bill), `2519` pin, `2711` allowlist.

## Mutation checks
Recorded in `docs/private/build-1215/RR-2-report.md` (private); each rule above broken in turn and its named test goes red.
