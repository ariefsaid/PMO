# Project Administrator: project purchasing, no approval rights

## Scope

In scope: the existing built-in role `project_administrator` (English "Project Administrator", Bahasa "Administrator Proyek"; Engineer access level) becomes the project purchasing role (#1409, owner ruling 2026-11-29). It raises purchases, records each step's document (request, quotations, order, receipt, supplier invoice, payment) and requests approval; it approves nothing. It works on purchases that belong to a project only.
Out of scope: a new role (the existing one is extended); approval routing to the Operational manager (#1407, wired when that role lands); attaching phase files (quotation, receipt and invoice files stay with the purchasing managers); the payables list and any company-wide finance screen.

## Requirements

- FR-PAR-001: The Project Administrator shall keep the Engineer access level and hold the price right (`sees_prices`) (owner ruling). **Money-visibility change for every organisation:** where an organisation hides prices from requesters, a Project Administrator is shown every figure the price right lifts on the records it reads: purchase prices, quotes, bills and payments, and also committed and open-commitment spend per project, the unit-rate catalogue, equipment-plan line rates and subcontract certificate lines it can read; with hide-prices off nothing changes.
- FR-PAR-002: The Project Administrator shall read every purchase of its organisation that belongs to a project (every project, not only those it works on; owner ruling, narrowed when user-defined roles land), with its quotes, orders, receipts, bills and payments, and shall read no purchase without a project (overhead) other than one it raised itself.
- FR-PAR-003: The Project Administrator shall raise a purchase for a project and request its approval; if it tries to raise one with no project, then the system shall refuse.
- FR-PAR-004: The Project Administrator shall hold the ordering right whatever the organisation's ordering list names: start quoting and order an approved project purchase, record and select supplier quotes, and record the order. It shall never order a purchase that has not been approved.
- FR-PAR-005: When a project purchase with a recorded approval is Ordered, the Project Administrator shall confirm its receipt and record the goods receipt.
- FR-PAR-006: The Project Administrator shall record a project purchase's supplier invoice (while it is shown prices) and its payment only when the purchase has a recorded approval; if it has none (including one a manager recorded straight to an order), then the system shall refuse (`PA_NOT_APPROVED`), and no receipt or bill the role records moves an unapproved purchase forward.
- FR-PAR-006a: The Project Administrator shall record a payment only when a supplier bill is recorded on the purchase (`PA_PAY_NEEDS_BILL`), and never on a purchase it raised or whose supplier or amount it set, by naming the supplier or selecting a quote (`PA_PAYS_OWN_SUPPLIER`); another person records that payment.
- FR-PAR-006b: Where a connected system owns the organisation's purchases, the system shall refuse the role's supplier invoice and payment steps (`PA_ERP_OWNED`).
- FR-PAR-007: The Project Administrator shall hold no approval right: approving or returning a request, approving a purchase amount, deciding an order variation, approving a bill match, and approving a receiving excess are refused.
- FR-PAR-008: If a Project Administrator writes to a purchase with no project through any path, then the system shall refuse (`PA_PROJECT_ONLY`), except the requester's own steps on a purchase it raised itself.
- FR-PAR-009: If a person of another organisation asks for any of this, then the system shall refuse, whatever the role.

## Acceptance

- AC-PAR-001: Given the catalogue, then `project_administrator` keeps the Engineer level and holds `sees_prices`; the Engineer role is unchanged. (pgTAP 2912, unit `builtInRoles.test.ts`)
- AC-PAR-002: Given project and overhead purchases, when the Project Administrator reads purchases, quotes, bills and payments, then it sees the project ones and none of the overhead ones. (pgTAP 2912)
- AC-PAR-003: Given an approved project purchase, when the Project Administrator quotes it, selects the quote and orders it, then each step is recorded; ordering a Draft purchase or raising one with no project is refused. (pgTAP 2912)
- AC-PAR-004 / 005 / 006: Given an Ordered, Received and Vendor Invoiced project purchase, when the Project Administrator confirms receipt, records the supplier invoice and pays, then each succeeds; paying a Draft purchase is refused. (pgTAP 2912)
- AC-PAR-007: Given the ordering right, then the receiving excess approval is not the Project Administrator's. (pgTAP 2912)
- AC-PAR-008: Given an overhead purchase, when the Project Administrator orders, quotes, bills or pays it, then it is refused. (pgTAP 2912)
- AC-PAR-009 / 010: Given an Engineer job role or another organisation's Project Administrator, then none of these rights apply. (pgTAP 2912)
- AC-PAR-011: Given a request waiting for approval, when the Project Administrator approves, returns or approves its amount, then it is refused. (pgTAP 2912)
- AC-PAR-012: Given a Project Administrator on the purchase screen, then it is offered receipt, supplier invoice and payment on an approved project purchase and never Approve or Return. (unit `mainAction.projectAdmin.test.ts`, `policy.jobRoleRights.test.ts`)
- AC-PAR-014: Given a purchase with no recorded approval (its own Draft, a manager's Draft, or one a manager ordered without approval), when the Project Administrator records a bill or receipt, confirms receipt or pays, then it is refused and the purchase does not move. (pgTAP 2912)
- AC-PAR-015: Given an approved, invoiced purchase it raised, or whose quote it selected, when the Project Administrator pays, then it is refused. (pgTAP 2912)
- AC-PAR-016: Given an approved purchase with no supplier bill, when the Project Administrator pays, then it is refused. (pgTAP 2912)
- AC-PAR-017: Given an organisation whose purchases a connected system owns, when the Project Administrator pays, then it is refused. (pgTAP 2912)
- AC-PAR-013: Given a Project Administrator signed in on the screen, when they raise a project purchase and request approval, then neither it nor a manager's request waiting for approval offers them Approve; once the manager's request is approved, they record its order, receipt, supplier invoice and payment and it reaches Paid. (e2e `JOB-PAR-project-admin-purchasing.spec.ts`)
