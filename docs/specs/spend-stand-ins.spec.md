# Spending stand-ins (#3233)

Ruling: OD-SCOPE-3 amendment (Director, 30 Nov 2026), `docs/decisions.md`. Migration 2910; proof
`supabase/tests/2910_spend_route_stand_ins.test.sql` (SRS-###); journey `pmo-portal/e2e/JOB-PM-stand-in-approves-purchase.spec.ts`.

## Requirements (EARS)

- FR-SRS-001: Where a stand-in row is marked for spending, while it is in its date window and not revoked, when a purchase,
  top-up, variation, expense claim or site cash plan line is within budget on the project's own approver route and the person
  away is that project's manager or deputy and is named on the route, the portal shall name the stand-in beside them.
- FR-SRS-002: The portal shall not name a stand-in on a senior, tiered, over-budget, unknown-figure, flat or Admin-only route,
  nor where a default approver fills an Admin-only route.
- FR-SRS-003: The portal shall never name the requester, the purchase's own requester, a disabled person, a stand-in below the
  access level that decides spending, or a stand-in's own stand-in (one hop).
- FR-SRS-004: A new stand-in row shall not be marked for spending. The person away (for a stand-in at their access level or
  below) or an Admin may mark or clear it; each change is audited.
- FR-SRS-005: When a stand-in decides, the decision's audit line shall record `acting_for` (the person stood in for); when the
  decider is on the route in their own right it shall record none.
- FR-SRS-007: The stand-in shall carry the person away's separation of duties: no stand-in for a person away who activated the
  project's active budget or raised the purchase; the person away shall not pay a purchase or claim a stand-in decided for them.
- FR-SRS-008: While a mark the person away set is in force, the portal shall name the stand-in only while the stand-in's access
  level is at or below the person away's (checked at each decision); an Admin's mark is not re-checked.
- FR-SRS-009: A deputy's stand-in marked for spending shall read the project's money page, as a manager's stand-in does.
- FR-SRS-006: The purchase and claim screens shall show a stand-in approver as "<stand-in> for <person away>", and the record
  history shall show the decider "for" the person stood in for.

## Acceptance criteria

- AC-SRS-010: Given a stand-in set for material requests only, when a within-budget purchase routes to the manager away, then the
  stand-in is not named and cannot decide it.
- AC-SRS-001: Given the manager away marks the stand-in for spending, when the same purchase is read, then the stand-in is named,
  shown "for" the manager away, and approves it; the audit line records `acting_for` the manager away.
- AC-SRS-011/012/013/014/016: Given tiers on, an over-budget purchase, a senior route, a default-filled Admin-only route or a flat
  route, then no stand-in is named.
- AC-SRS-030/031: Given the stand-in or another manager tries to mark the row, or the manager marks a stand-in above their own
  access level, then it is refused; an Admin may mark any.

## Owning layer

pgTAP owns every AC above (`2910_spend_route_stand_ins.test.sql`); the screen text is owned by Vitest
(`approvalRoute.test.ts`, `RecordHistory.test.tsx`); the job journey is the JOB-PM e2e.

## Not in this slice

- A screen to mark a stand-in for spending (set through `set_stand_in_covers_spending`; the approval settings screen is a follow-up).
- A requester below approval rank does not see the stand-in in "waiting for" (their route has no figures, so it is not
  within budget for them); the stand-in still sees the decision waiting.
