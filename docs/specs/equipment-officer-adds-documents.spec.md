# Equipment officer adds equipment documents

Chart step 40: the Equipment Officer collects a unit's permit documents into the register. Extends FR-010 of `job-role-step-rights.spec.md` (read and renew) with adding.

## Requirements

- FR-010a: While a member holds the Equipment Officer job role, the system shall let them add a document (type, number, issue date, expiry date, place, file) to an equipment unit in their organisation.
- NFR-001: The system shall keep archiving a document, any person's document, and overwriting or deleting a stored file refused to that role; documents of other organisations refused; and a member without the job role (including light accounts) with no new right.

## Acceptance criteria

- AC-EO-ADD-001: Given an Equipment Officer on a unit's page, when they add a document with an expiry date, then it is listed on the unit with its number and date; archiving it, adding a person's document, adding to another organisation's unit, and overwriting or deleting a stored file stay refused, and a member without the job role cannot add.

## Owning layers

- pgTAP `supabase/tests/2836_equipment_officer_adds_documents.test.sql` (migration `2836`).
- Unit: `src/auth/policy.jobRoleStepRights.test.ts`, `pages/equipment/ExpiryDocumentsCard.test.tsx` (the add button and the empty text follow `can('create', 'expiryDocument')`).
- Role-job e2e: `e2e/JOB-EO-adds-equipment-document.spec.ts`.
