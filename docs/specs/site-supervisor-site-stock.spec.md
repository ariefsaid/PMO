# Site supervisor: site stock and default report validation (slice S1, migration 2886)

Ruling (Director, 30 Nov 2026): **the supervisor files, the keeper posts.** A site supervisor records what arrived and what
is left over on the sites of the work orders they supervise; the location's keeper (or the receiver the sender named)
puts it into stock. Access levels are unchanged; every right below is held-only (the `site_supervisor` key itself).

"Supervises a work order" means today, inside the work order's dates: its responsible person, or the field controller of a
crew rostered on it (`supervisor_task_issue_work_orders`, 2725). An ended roster, a cancelled work order or a disabled
account supervises nothing.

"A location has a keeper" means a keeper is named for it, or, when none is named, one of 2825's keepers by default keeps it:
an active holder of the storekeeper key, or an active member with no key at the storekeeper's level who works on a work order
whose site it is (its responsible person, or in a crew rostered on it today).

## Requirements

- **FR-SS-001** When a site supervisor counts a sent transfer to the site location of a work order they supervise, the
  system shall record the counted and accepted quantity of every line (the shortfall is what was sent minus what was
  counted) as the supervisor's site count, and post nothing, where that location has a keeper or the sender named a
  receiver. The transfer stays Sent and waits for that keeper or receiver.
- **FR-SS-002** Where the destination location has no keeper at all and the transfer names no receiver, the supervisor's
  count shall be the receipt: it posts like any receipt, and an open shortfall waits for a keeper or an Admin.
- **FR-SS-003** The system shall accept one site count per supervisor and transfer, and shall show it to the keeper, whose
  receipt starts from that count.
- **FR-SS-004** Out of a site that has a keeper, the keeper sends (the supervisor is refused, `STK_NOT_KEEPER`). A site
  supervisor sends only from the site location of a work order they supervise that has no keeper at all; the system shall
  refuse a destination with no keeper (`STK_NO_KEEPER`) and a named receiver who does not keep the destination
  (`STK_RECEIVER_NOT_KEEPER`). The destination's keeper receives it. The send screen offers a supervisor only those source
  sites, and on such a send no destination with no keeper.
- **FR-SS-005** The system shall let a keeper of either end, the addressed receiver or an Admin settle a shortfall; being
  the sender alone shall not (so the supervisor never settles a shortfall on their own send). A write-off stays Admin-only.
- **FR-SS-006** While the Admin has set no daily-report validator list, a site supervisor shall validate, return and
  correct daily reports on the work orders they supervise only, never their own report; their queue and needs-you list
  show exactly those reports. An Admin list that leaves the key out leaves the supervisor out.

## Acceptance

- **AC-SS-001** Given a delivery of 10 to a kept site of the supervisor's work order, when the supervisor records 9, then
  the delivery is still Sent, the site holds nothing new, and the keeper sees "Counted on site" with 9 and receives it,
  leaving a shortfall of 1 that the keeper settles. The supervisor is not offered the kept site as a source; its keeper
  sends the leftover back. (pgTAP `2886_site_supervisor_site_stock`; journey
  `JOB-RR-site-supervisor-site-stock`.)
- **AC-SS-002** Given a site with no keeper, when the supervisor counts a delivery that names no receiver, then it is
  received on that count; a delivery that names a receiver waits for that receiver. (pgTAP)
- **AC-SS-003** Given a kept site, the supervisor cannot send out of it and its keeper sends. Given the supervisor's send from
  a site with no keeper, when it targets a location with no keeper or names a non-keeper, then it is refused; when the store's
  keeper counts it short, the supervisor cannot settle the shortfall and the keeper can. (pgTAP; journey for the kept site)
- **AC-SS-004** Given reports on a supervised and an unsupervised work order, then the supervisor validates, returns and
  corrects the first only, never their own; a disabled account or an ended roster validates nothing. (pgTAP)
