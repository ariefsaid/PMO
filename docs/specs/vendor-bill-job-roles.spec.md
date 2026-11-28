# Vendor bill job roles

## Scope

In scope: the equipment officer and the buyer job roles reading vendor bills and their three-way match; the equipment officer entering a bill for a rental purchase through the existing bill entry path; the buyer seeing bills and paid status; the equipment officer being shown prices.
Out of scope: a Draft bill state, handing a bill on into approval, and approving a bill (a separate feature, owned by the equipment manager); a buyer entering a bill; the officer's child sections of a purchase (items, receipts, orders).

## Requirements

- FR-VBJR-001: When an equipment officer opens a vendor bill of a **rental** purchase, the system shall allow the person to read its match, subject to organisation and price-visibility rules.
- FR-VBJR-002: When an equipment officer records a supplier bill on a rental purchase, the system shall use the existing bill origination states and validations.
- FR-VBJR-003: While the organisation's ordering-role setting names the buyer job role, when a buyer opens a purchase of the organisation, the system shall show its vendor bills, their match and its paid status, subject to price-visibility rules.
- FR-VBJR-004: The system shall preserve separation of duties for match exceptions and shall not grant payment or exception approval to either job role.
- FR-VBJR-005: Where an organisation hides prices from requesters, the system shall show an equipment officer prices, as it already does a buyer, so that the officer can check a rental vendor's invoice amount. **This is a money-visibility change for every organisation:** the equipment officer job role gains the price right in the shared role catalogue; with hide-prices off nothing changes.
- FR-VBJR-006: If an equipment officer asks for a purchase, bill or bill match of a purchase that is not a rental, then the system shall refuse, and shall refuse any bill entry on it.
- FR-VBJR-007: If the organisation's ordering-role setting does not name the buyer job role, then the system shall refuse the buyer the bills and the bill match, and shall show only the purchases the buyer could already read.
- FR-VBJR-008: If a person asks for a purchase of another organisation, then the system shall refuse, whatever the job role.
- FR-VBJR-009: The read rules for purchases and bills shall test the person's job role once per query and shall not call a function per row.

## Acceptance

- AC-VBJR-001: Given a rental purchase's bill in the organisation, when an equipment officer opens its match, then the match is readable under the applicable price rule.
- AC-VBJR-002: Given a rental purchase, when an equipment officer records a bill, then the bill is created through the existing origination path; given any purchase, when a buyer tries to record a bill, then the system refuses.
- AC-VBJR-003: Given either job role, when the person attempts to approve a match exception or record payment, then the system refuses; given a bill author who has an approver role, when they attempt to approve its exception, then the system refuses.
- AC-VBJR-004: Given a buyer named in the ordering-role setting and a purchase with bills, when the buyer opens the purchase, then its bills and paid status are visible.
- AC-VBJR-005: Given an unrelated role, a non-rental purchase for an equipment officer, a buyer not named in the ordering-role setting, or a purchase of another organisation, when the person requests the purchase, its bills or its match, then the system refuses.
- AC-VBJR-006: Given an organisation that hides prices, when an equipment officer opens a bill match, records a rental bill or runs the rental invoice check, then each succeeds; a buyer is shown prices; a site supervisor and a storekeeper are still not.
- AC-VBJR-007: Given an equipment officer reading purchases or bills, then the plan tests the job role once per query and calls no per-row function.
