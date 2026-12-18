# UI lessons for the next screen

Read this before auditing, building or reviewing a screen. In the handover, name the relevant
lesson and how you checked it. Reuse the evidence for equivalent consumers. Keep examples,
screenshots and decision references private when they contain customer information.

| ID | What went wrong | What to do next time | Evidence to bring to review |
|---|---|---|---|
| UX-01 | A setup action appeared where people could not tell what it did or why it mattered. | Start with the role's immediate decision. Explain why each action belongs at that point in the job. | Show the action in context and the outcome it leads to. |
| UX-02 | A complaint about a long list became a request for pagination before anyone understood the task. | Treat feedback as a symptom. Compare alternatives against the decision the person needs to make. | Explain what the chosen design makes easier and what it costs. |
| UX-03 | Redesign work changed shared internals without opening the intended reference or improving the screen. | Walk the real job, open the reference and inspect the existing screen first. | Capture the same role and state before and after. |
| UX-04 | A Users redesign lost filters, column selection and rows per page. | Inventory capabilities before design. Give moved controls working destinations. Keep proposed removals until the owner names them. | Exercise each item against the original inventory, including moved actions. |
| UX-05 | Restyling parts left awkward groupings and a version label detached from any meaningful group. | Decide hierarchy and proximity across the whole screen before polishing components. | Compare the first viewport and scroll region with the approved picture. |
| UX-06 | Selecting timesheets required activating a selection mode before choosing a row. | Check whether visible, familiar controls can perform the action directly. Preserve keyboard, permission and bulk-action safeguards. | Walk selection, correction and completion as the actual role. |
| UX-07 | Stacked tables and undifferentiated cost rows made comparisons difficult. | Evaluate one comparison view, category subtotals and expandable details. Keep exact values, scope and contributing records reachable. | Demonstrate the decision with sparse and busy data. |
| UX-08 | A reviewer explained a screenshot using a different branch. | Match the revision, role, state, viewport and theme before diagnosing. Mark a mismatch as unverified. | Identify the tested revision and repeat the reported interaction. |
| UX-09 | The canvas colour passed while a visible dividing line remained. | Inspect the boundary the person sees. Check borders, shadows, spacing and grouping alongside colour. | Show the affected region at the reported size. |
| UX-10 | A builder accepted its own placement decisions. | Separate design, implementation and review. Return placement questions to Sally. | A fresh reviewer compares the working screen with the approved target and attempts the job. |
| UX-11 | Repeating every route and role combination consumed time without resolving usability. | Test each shared behaviour once, scan all bindings and inspect differences in data, role, state or interaction. | Name the representative, its consumers, exceptions and remaining gaps. |
| UX-12 | A guessed layout was proposed across many lists despite a different approved reference. | Confirm the scope of a shared design before applying it to consumers. | Identify the approved pattern and any consumer that needs a separate decision. |

## Updating this record

When a mistake recurs or is costly, record the observed failure, cause, correction and proof.
Extend the existing row when the cause is the same. Prefer a regression test or guard when
the failure is measurable. Keep design judgments scoped to the job. A lesson becomes a
product-wide rule only through an explicit decision. Use `bmad-project-context record`
for an observed mistake that must be visible at repository entry.

See [the workflow](screen-workflow.md) and [evidence requirements](evidence-check.md).
