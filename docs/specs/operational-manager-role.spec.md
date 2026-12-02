# Operational Manager built-in role (#1407)

## Scope

In scope: one new built-in role, `operational_manager` (English "Operational Manager", Bahasa "Manajer Operasional"): Project Manager access level, project function, manager tier, listed between Executive and Project Manager. It oversees every project of the organisation: each project's money position (gross margin included) and its procurements. It activates a budget version someone else drafted, as Finance, Executive and Admin do.
Out of scope: company-wide finance (the finance module, financial statements, the management pack, work in hand beyond the projects it manages), which stays with Finance, Executive and Admin; spending not tied to a project (overheads); admin-defined roles (ADR-0103).

## Requirements

- FR-OPM-001: The system shall provide a built-in role `operational_manager` with base level Project Manager, tier manager, function project, sort order 25, and default English and Bahasa Indonesia names; it holds the price right and the billing-step read right, as the other manager roles do.
- FR-OPM-002: While a person holds the Operational Manager role, the system shall show them the money position of every project of their organisation, including projects they do not manage, and every procurement tied to a project.
- FR-OPM-003: While a person holds the Operational Manager role, the system shall not show them a procurement or an expense claim that is tied to no project (an overhead), nor any row recorded against one, unless they raised it themselves.
- FR-OPM-004: When an Operational Manager activates a Draft budget version that someone else drafted and they did not edit, the system shall activate it; when they drafted or edited that version, the system shall refuse (separation of duties, enforced by `activate_budget_version`).
- FR-OPM-005: The system shall refuse an Operational Manager the finance module and company-wide finance reads.
- FR-OPM-006: If a person of another organisation reads or activates any of these records, then the system shall refuse, whatever the role.

## Acceptance

- AC-OPM-001: Given the catalogue, then `operational_manager` exists with the stated base level, tier, function, order and names, and holds exactly `sees_prices` and `billing_steps_view`. (pgTAP 2911, unit `builtInRoles.test.ts`)
- AC-OPM-002: Given an Operational Manager who manages no project, when they read a project's money position, then it is returned; a Project Manager who does not manage it is refused. (pgTAP 2911)
- AC-OPM-003: Given project and overhead procurements and expense claims, when an Operational Manager reads them, then the project ones and their own overhead request are returned and other people's overheads, and the lines and payments recorded against them, are not; another manager role still reads the overheads. (pgTAP 2911)
- AC-OPM-004: Given a Draft drafted by a Project Manager, when an Operational Manager activates it, then it is Active; given a Draft the Operational Manager edited, then activation is refused. (pgTAP 2911, unit `policy.operationalManager.test.ts`)
- AC-OPM-005: Given an Operational Manager, when they read the finance hub figures or the company financial statement, then it is refused. (pgTAP 2911, unit `policy.operationalManager.test.ts`)
- AC-OPM-006: Given an Operational Manager of another organisation, then they read none of these projects' money, procurements or claims and cannot activate the budget. (pgTAP 2911)
- AC-OPM-007: Given an Operational Manager signed in on the screen, when they open a project they do not manage, then they see its money position and its procurement, and they activate the Draft budget a Project Manager drafted; Finance is not offered to them. (e2e `JOB-OPM-operational-manager-oversees-projects.spec.ts`)
