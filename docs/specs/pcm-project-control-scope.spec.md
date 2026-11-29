# Project Control Manager: project-control steps on every project

Owner ruling, 29 Nov 2026: "yes PCM covers every project for project control steps" (#3137). The Project Control Manager job role
(access level Project Manager) acts on the project-control steps of every project in its organisation, including projects it does
not manage. Migration 2835; proven by `supabase/tests/2835_pcm_project_control_scope.test.sql`,
`pmo-portal/src/auth/policy.pcmProjectControl.test.ts` and `pmo-portal/e2e/JOB-PCM-every-project.spec.ts`.

## Requirements

- FR-PCM-001: While a signed-in active member holds the Project Control Manager job role, when they act on a work order's billing
  step (mark done, skip, name the person, attach a document, add a step), the system shall allow it on every project of their
  organisation, including projects they do not manage.
- FR-PCM-002: While a signed-in active member holds the Project Control Manager job role, when they validate, return or correct a
  daily site report, the system shall allow it on every project of their organisation.
- FR-PCM-003: While a signed-in active member holds the Project Control Manager job role, the system shall let them read and set a
  work order's plan and read plan against actual on every project of their organisation (already true before 2835: the money-scope
  rule limits only the Project Manager and Deputy Project Manager job roles).
- FR-PCM-004: The system shall not widen any other Project Manager right for this job role: rights limited to the projects a manager
  manages (for example entering a daily report) stay limited, and rights a Project Manager holds today are unchanged.
- FR-PCM-005: If the author of a daily site report tries to validate or return it, then the system shall refuse, whatever their job role.
- NFR-PCM-001: The system shall keep organisation isolation, active membership and the field-account refusal; a member without
  the job role gains nothing.
- NFR-PCM-002: Where a policy reads the job-role test, the system shall evaluate it once per query, not per row.

## Acceptance criteria

- AC-PCM-001: Given a Project Control Manager and an issued work order on a project managed by someone else, when they attach a
  document, name the person and mark the current billing step done, and add a step, then each is saved and the next step opens.
- AC-PCM-002: Given a submitted report written by someone else on a project the control manager does not manage, when they validate
  it, then the validation passes the authority check; given their own report, then validating and returning are refused.
- AC-PCM-003: Given a work order on a project the control manager does not manage, when they set its plan, then the plan line is
  saved and readable, and plan against actual reads.
- AC-PCM-004: Given another project's manager without the job role, a Construction Manager, or a member without a plan level, when
  they try the same, then they are refused; and the control manager does not gain entering a daily report on that project.
- AC-PCM-005: Given a Project Control Manager of another organisation, or a field account, when they try any of the three, then they
  are refused.
- AC-PCM-006: Given the 2835 arm removed from each rule, when the control manager tries the step, then it is refused (the test binds).
- AC-PCM-007: Given the control manager reads plan lines, then the role tests are planned once per query.
