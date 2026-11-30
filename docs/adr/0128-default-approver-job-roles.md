# ADR-0128 — A purchase with no named approver goes to the job role that answers for it

- **Status:** Accepted (28 Nov 2026, owner rulings on the role-rights round)
- **Deciders:** Director, under the owner's rulings
- **Related:** ADR-0016 (RLS is the authority), ADR-0019 (server-enforced separation of duties). **Spec:** [`docs/specs/default-approvers.spec.md`](../specs/default-approvers.spec.md).

## Context

Approval routing names approvers per project and a senior set per organisation. An organisation that has named
none (the shipped state of every new organisation) routed a within-budget purchase to "flat": any Project Manager,
Finance or Executive could decide it. A contractor's process names a job role that answers for each kind of purchase,
so out of the box the right person was neither notified nor the only one able to act. Three settings also shipped
empty (who orders, who reviews a quantity change), so the feature worked only after an Admin set them.

## Decision

1. **When no approver is named, the default approver is a job role by purchase kind.** Goods: the project's deputy, else
   its project manager. Services and rentals: the active holders of the Procurement Manager job role. A deputy who is
   inactive, below the deciding level or the requester gives way to the project manager.
2. **The default adds an approver; it never takes a decision away.** Where the route on dev is open to everyone
   (flat) it stays open, so Finance, an Executive and any Project Manager still decide, and the default approver is
   named and notified on it. Where the route on dev would be Admin-only, the default approver decides, unless the organisation has configured a senior set: nobody in it can decide, and its own setting is never overridden by a default, so the route stays Admin-only. Named
   approvers and the senior set are untouched, and senior-first stays. The same holds for what follows a purchase (a
   billed-amount top-up, a variation) and for who is notified. Narrowing a route to the default approver alone is
   out of scope: a future "only the named approver decides" setting, not a default.
3. **The requester never decides**, whoever the default names, nor the person who raised a variation, nor the
   purchase's own requester on a variation or top-up on it. With nobody eligible the route is as on dev.
4. **Purchases only.** Expense claims, imprest and projectless purchases keep today's routing.
5. **Settings ship working.** Unset ordering roles mean Buyer (an explicit empty list means nobody and Admin can reset
   to the default); Project Control Manager reviews quantity changes by default. The job-role defaults apply only
   while built-in roles are on.
6. **The kind is data.** `purchase_types.is_service` joins `is_rental`; names are never compared. The starter Service
   type carries it.

## Consequences

- Every restated route caller passes the purchase id (`p_procurement`); a later restatement of
  `transition_procurement`, `approve_procurement_amount`, `decide_po_variation` or `procurement_amount_eligibility` must
  keep it, or the default approver is silently no longer named where the route on dev is Admin-only. `default_purchase_routes` and
  `default_purchase_followups` call each decision, so they go red.
- A default approver must hold the access level that can decide a spend: a deputy below it would approve blind, so is not named.
- A person who holds the Procurement Manager job role can decide every service and rental purchase in the organisation.
- Deferred: a per-type setting of the answering job role, and an Admin control for `is_service`; the rule is fixed in
  `purchase_default_approver_ids` until a client needs another mapping.
