# HR Officer forms a crew (#3155)

Owner ruling, 29 Nov: "HR officer can form a crew."

## Requirements (EARS)

- **FR-HRC-001** While a signed-in member holds the HR Officer job role, the system shall let them create a crew (with its
  standard roles) in their organisation.
- **FR-HRC-002** While a signed-in member holds the HR Officer job role, the system shall let them add a person to a crew,
  set that person's crew role, and end the person's placement, in their organisation.
- **FR-HRC-003** The system shall keep editing and archiving a crew with the crew managers (Admin, Executive, Project
  Manager); the HR Officer gains neither.
- **FR-HRC-004** The system shall give nothing new to a person with no job role, another job role, a light (field) account,
  or anyone outside the organisation.

No separation-of-duties pair is created: forming a crew or placing a person approves nothing.

Mechanism: the job-role key, held-only (`actor_holds_job_role('hr_officer')`), on the crew, standard-role and placement
write policies (migration 2831). Access levels are unchanged. `can('create'|'edit', 'crew')` mirrors it in the screen.

## Acceptance

- **AC-HRC-001** Given an HR Officer, when they make a crew on Crews and add two people, then the crew and both people show.
  Owner: `pmo-portal/e2e/JOB-HR-forms-a-crew.spec.ts`.
- **AC-HRC-002** Given an HR Officer, when they try to archive a crew, then it stays live; given an Engineer with no job role,
  a Storekeeper, or another organisation's HR Officer, when they form a crew or change a placement, then it is refused.
  Owner: `supabase/tests/2831_hr_officer_forms_crews.test.sql`.
