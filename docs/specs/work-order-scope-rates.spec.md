# Work order scope lines show the rate that applies

Issue #3191, part of the work-orders map (#2516).

## Scope

In scope: the work order's "Scope and progress" lines show the unit rate that applies and the line value, to a person who sees prices; a line with no rate says so and links to the line in the project's rate list; the rate list gets a search by item code or description.
Out of scope: any new right (the existing price gate decides who sees a rate), changing how daily reports price progress, rate writes.

## Requirements

- FR-WSR-001: Where the person sees prices, each scope line shall show the line's rate for the work order's area, else the line's contract rate, and the line value (allocated quantity × that rate), in the project's currency.
- FR-WSR-002: If a line has neither an area rate nor a contract rate above zero, then the line shall say it has no rate and link to that line in the project's rate list.
- FR-WSR-003: Where the person does not see prices (an organisation that hides prices from requesters, a role without the price right), the system shall show the table as before and the read shall return no area rate.
- FR-WSR-005: Where the person holds the price right (and the organisation's setting lets them see prices), the rate list shall show a contract line's rate, in the list and in the line's drawer, where the no-rate link lands; a role without the price right sees the list as before.
- FR-WSR-004: The project's rate list shall offer a search by item code or description over its lines.

## Acceptance

- AC-WSR-001: Given a work order in an area with an area rate on a line, when a person who sees prices reads the work order's area rates, then they receive that rate as exact text; an Admin and a Lead Engineer both do. (pgTAP 2838)
- AC-WSR-002: Given an organisation that hides prices, when a person without the price right reads them, then they receive none. (pgTAP 2838)
- AC-WSR-003: Given a work order with no area, then no area rate is returned. (pgTAP 2838)
- AC-WSR-004: Given another organisation's person, then no rate is returned. (pgTAP 2838)
- AC-WSR-005: A signed-out caller cannot call the read. (pgTAP 2838)
- AC-WSR-006: With hide-prices off everyone sees prices, so the area rate is returned. (pgTAP 2838)
- AC-WSR-008: The rate that applies is the area rate, else the contract rate, else none; the value is quantity × rate rounded once to cents. (unit `workOrderScopeRate.test.ts`)
- AC-WSR-009: A priced view shows rate and value per line, naming each rate area or contract; no rate says so and links to the line; while the area rates load or fail no rate is guessed. A view without prices shows the table as before. (unit `ScopeSection.test.tsx`)
- AC-WSR-010: The rate list narrows as the person types, says when nothing matches and offers a way back. (unit `BoqSearch.test.tsx`)
- AC-WSR-011: Given a Lead Engineer signed in on the work order screen, they read each line's rate and value, the rate named area or contract; an Engineer without the price right sees the same lines with no rate. (e2e `JOB-WSR-work-order-scope-rates.spec.ts`)
- AC-WSR-012: The rate list's Rate column follows the price right: a Lead Engineer reads it in the list and the line drawer; an Engineer without the right reads none, even while the organisation hides nothing. (unit `BillingTab.test.tsx`)
