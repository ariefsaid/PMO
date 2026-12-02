# SPK project tax setup

Job: as an SPK author, use the project tax setup so a draft has the correct basis without repeating configuration.

FR-001 When creating an SPK, the form shall default treatment, rate and base from the project; the author shall choose whether the order value includes tax and may deliberately override the per-order base. The rate remains inherited and amounts are calculated read-only.
FR-002 While setup is incomplete, creation shall be blocked and a translated project setup link offered.
FR-003 When project facts load or change, the summary and calculation shall refresh.
FR-004 The standalone form shall load live Area/Group lists.

AC-SPKT-001 Given missing setup, when entering a value, then creation is blocked and project setup is linked.
AC-SPKT-002 Given configured setup including zero, when entering a value, then existing arithmetic calculates inherited facts.
AC-SPKT-003 Given a project switch or delayed load, when facts arrive, then only current facts apply.

Readiness: inclusive/exclusive are the only supported treatments (taxTreatment.ts); neither denotes exemption without a rate. A non-null valid rate including zero and valid base are required, checked through parseStandaloneTaxFacts at amount zero. No schema or server changes. Setup lives in the project header contract value editor; open project in a separate tab to preserve draft fields. The author can refresh project choices explicitly on return. The existing contract-value editor is the setup destination; the link opens its project overview, where authorized money roles use Edit contract value.

AC-SPKT-004 Given live organisation lists, when creating on the standalone screen, then Area and Group selections reach the create payload (component).
AC-SPKT-JOB-001 Given a Project Manager and project setup saved by a money authority, when creating an SPK on screen, then the saved draft retains the calculated tax and chosen Area/Group (journey).

FR-005 When returning after project configuration, the author shall be able to refresh project tax without discarding draft fields.
FR-006 While refresh is pending, the refresh action and draft creation shall be disabled; when refresh fails, the form shall keep the draft and show a retryable error.
AC-SPKT-005 Given an entered draft, when refreshing configured tax, then draft inputs remain and the inherited calculation becomes available.
AC-SPKT-006 Given a refresh failure, when retrying, then the error remains actionable and creation stays blocked until valid project facts arrive.
Refresh uses the existing project-choice query refetch; ordinary query focus behavior remains. No native window-focus workaround, input-focus reads or polling.

AC-SPKT-007 Given an exclusive project, when the author records an inclusive PO, then the saved treatment is inclusive and tax is extracted from its value.
AC-SPKT-008 Given inherited tax facts, when the author deliberately overrides the base, then the calculation and saved fraction use that base; returning to project basis restores the inherited fraction.
The existing apply_standalone_tax_base server trigger recomputes tax from value, treatment, rate and fraction, regardless of client tax amount.
