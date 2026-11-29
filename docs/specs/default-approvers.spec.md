# Default approvers

## Requirements

- FR-001: When ordering roles are unset, the portal shall permit the Buyer job role to order approved purchases. An explicit Admin selection, including an empty selection, takes precedence. Existing empty selections migrate to unset; a future empty selection is explicit. Admins can reset to the default.
- FR-002: When a purchase reaches the project approval route and no named project approver exists for its tier, the portal shall name as its default approver the project deputy, or its project manager if no deputy is assigned, for goods, and the active Procurement Manager holders for services and rentals (never the requester). The default adds to the route on dev and never takes a decision away from anyone it admits: where the route is open to everyone it stays open and names the default approver, and where it would be Admin-only the default approver decides, unless the organisation has configured a senior set (nobody in it can decide, so the route stays Admin-only: an organisation's own setting is never overridden by a default).
- FR-003: When the requester is the only default candidate or no candidate exists, the portal shall leave the route as on dev. The requester shall never approve their own request, nor the variation or top-up on it.
- FR-004: The portal shall preserve senior-first escalation for over-budget and unknown-figure purchases. Expense routes remain unchanged.
- FR-005: The portal shall include Project Control Manager in the default quantity-change approver roles, subject to the existing author, editor and submitter separation of duties.

## Acceptance criteria

- AC-001: Given unset ordering roles, when a Buyer orders an approved purchase, then the ordering action is allowed; given an explicit empty list, it is refused for a Buyer without other authority.
- AC-002: Given an Admin selection, when it is saved or reset, then the saved selection or default respectively governs ordering.
- AC-003: Given a within-budget goods purchase with no named project approver, when it is submitted, then the eligible deputy (or project manager if no deputy) is named and notified as its default approver and may decide it; everyone the route on dev admits still may.
- AC-004: Given a within-budget service or rental purchase with no named project approver, when it is submitted, then active Procurement Manager holders are named and notified as its default approvers and may decide it.
- AC-005: Given the requester is the only eligible default or no eligible default exists, when a purchase is submitted, then the route is as on dev, and the requester is never offered the decision.
- AC-006: Given an over-budget purchase with configured senior approvers, when it is submitted, then it routes to the senior set before any project default.
- AC-008: Given a purchase whose route on dev would be Admin-only (a named approver nobody can act as), when it is submitted, then its default approver is named, notified and may decide it, and other Project Managers still need an Admin; given a senior set is configured and nobody in it is eligible, then the route stays Admin-only and no default decides; given a route open to everyone, Finance, an Executive and any Project Manager still decide it.
- AC-007: Given a quantity change created or edited by another user, when an eligible Project Control Manager reviews it, then the review is allowed; the author, editor and submitter cannot review their own request.

## Notes

- A purchase type counts as a service when `purchase_types.is_service` is set (seeded for the starter Service type, backfilled for existing ones); rentals use `is_rental`. Anything else is goods. An Admin control for `is_service` is a follow-up.
- The default fills the place the project's named approvers would have held: the within-budget route and the fallback used when no senior set exists. Senior-first stays for over-budget and unknown-figure purchases when a senior set is named. Claims, imprest and projectless purchases keep today's routing.
- A deputy who is inactive, below the deciding level or the requester gives way to the project manager. A default approver must hold the access level that can decide a spend (a lower level cannot see the figures).
- FR-006: the same default approvers apply to a billed-amount top-up, a PO variation and their eligibility and shown route, and are the ones a submission notifies. Neither the person who raised a variation nor the purchase's own requester is named on it.
- The Buyer and Procurement Manager defaults apply only while built-in roles are on.
- Decision record: `docs/adr/0128-default-approver-job-roles.md`.

- Out of scope: narrowing a route to the default approver alone ("only the named approver decides"). It would take a decision from people the route on dev admits (Finance on an uncategorised purchase, an inspection purchase, an approver-role setting); a future per-organisation setting, not a default.
- Limit: a default approver must hold PM-level access or above (Deputy Project Manager and Procurement Manager are PM-level job roles). A lower-level approver, who cannot see the figures, is a separate, wider change.
