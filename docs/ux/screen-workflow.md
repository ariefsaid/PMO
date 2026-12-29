# Screen-owner workflow

This is the current sequence for a screen change. The design sources have distinct jobs:

| Source | Authority |
|---|---|
| [`DESIGN.md`](../../DESIGN.md) | Shared visual identity and tokens. The source values are in `pmo-portal/index.css`. |
| [`screen-rules.md`](screen-rules.md) | Required information, field meaning, interaction and responsive behaviour. |
| [`ui-catalog.md`](../ui-catalog.md) | Existing parts, blocks, templates and their examples. |
| [Lessons](lessons.md) | Observed mistakes to revisit during design and independent review. |
| [Project instructions](../../AGENTS.md) | PMO approval policy and BMad specialist roles. |

## Handoff between fresh chats

1. **Design.** Sally (`bmad-agent-ux-designer`) uses steps 1–4 below. Review the relevant
   specification, GitHub issue, existing tests and prior decisions. Walk the role's job.
   Identify friction and compare plausible solutions. Explain the choice in terms of the task.
   Draw the target, including layout, grouping, actions and important states. Record the
   capability inventory before changing the screen.
2. **Approval.** Show the owner the target picture. Record the approved picture, its scope
   and decision reference privately. A matching approved target can be reused within that
   scope. A reference from a library alone provides no approval. Keep proposed removals until
   the owner names them. Escalate a change to the design before building it.
3. **Build.** Start Amelia (`bmad-agent-dev`, which replaces `bmad-build`) in a fresh chat with the story, approved picture, relevant
   lessons and inventory. Use steps 5–6. Return unresolved placement to Sally. Preserve
   permissions and behaviour. Batch workers hand browser checks to the coordinator.
4. **Review.** Give a fresh `bmad-review` the diff, approved picture, original inventory
   and rendered evidence. Apply steps 7–8. Compare the actual task, layout and interactions
   with the approved design. Record gaps and retest corrections. The coordinator arranges
   evidence and integration. A passing check alone cannot decide usability.

Keep the handoff small. Link the inputs and name the changed scope, exceptions and unresolved
decisions. Use the [evidence format](evidence-check.md) for the original inventory and results.

## Sequence

1. **Name the job.** Record who arrives, what they need to do and the visible outcome. Use normal
   trade language and the context already available to that person.
2. **Keep the feature floor.** List figures, charts, filters, actions, menus, drawers and exports.
   Mark each to keep or move with a working destination. A removal requires the owner's words naming
   the capability. Preserve role restrictions, both locales, current record paths and recovery.
3. **Classify the change.** For a known defect, make a focused correction and preserve surrounding
   layout. For a redesign, compose the whole screen once around its job from shared library parts,
   after the floor and reference promise list are clear. Shared decisions are reviewed once per
   pattern; that does not authorize changing every consumer or loading that code on every route.
4. **Read the references.** Check the screen rules and catalog, then the relevant live ReUI example
   and the owner's reference when available. Record the closest pattern and the differences. A
   reference informs hierarchy and composition; PMO tokens, capabilities and the owner's explicit
   decisions remain in force.
5. **Compose from the library.** Name the library part for each region or record a specific gap.
   Keep the warm grey canvas. Keep primary actions near their evidence, distinguish unknown from zero,
   use meaningful scale and labels, and make sparse data look deliberate without stretching empty
   cards. Dense states keep their real columns, filters, sorting, paging and relevant row actions.
6. **Keep loading local and code scoped.** Show a stable loading shape for the part that is waiting,
   then its own error, retry, empty or loaded state. A shared style or behavior does not justify
   importing a heavy chart, grid, editor or export package on unrelated routes. Defer optional code
   until its route or interaction is needed, while preserving the first action and navigation.
   Runtime work follows [#3526](https://github.com/ariefsaid/PMO/issues/3526) and
   [#3534](https://github.com/ariefsaid/PMO/issues/3534): the 300,000-byte shared JavaScript allowance
   counts inside the route ceiling; the route ceiling is at most 480,000 bytes unless #3526 sets a
   lower per-route limit; startup allows at most 45 scripts and 100,000 additional CSS and language
   bytes through first content. Confirm the current issue's other read and timing constraints for a
   runtime change. These budgets are not permission to defer visible content or drop a capability.
7. **Review the evidence once, then fix what it shows.** Under #3551, test each shared
   behaviour once, scan all bindings and check exceptions directly. The coordinator reuses one
   browser journey per role job and one comparison with live ReUI per screen type. Check bundle
   and read budgets in development and reserve one 100-user campaign for the release candidate.
   Compare the first viewport and inner scroll
   region in sparse and busy states. Check both themes and languages, 390px and desktop, keyboard,
   focus, touch, loading, error, empty and restricted states as applicable. Run the Impeccable audit
   for a new or changed design. Inherited, unchanged consumers reuse current evidence and receive a
   mechanical check for integration; they do not get a blanket visual redesign. Apply one focused
   fix round and repeat the relevant proof. Keep unobserved combinations open for central verification.
8. **Verify and share.** Record the revision, command and result, pattern, retained actions, gaps
   and follow-up. Compare the working screen against the approved picture and exercise moved actions.
   Use `node scripts/proof.mjs /route --ref <url>` for the live library comparison.
   Judge a shared part once on the component gallery. Run `npm run dev` in `pmo-portal/` and open
   `/component-gallery`. It shows every shared part in the states it has, in English and Indonesian.
   `node scripts/proof.mjs /component-gallery --ref <url>` captures it beside the library. A preview
   build has the page too. For a local preview, build with `COMPONENT_GALLERY=1 npm run build`.
   A production build does not contain it.
   In the private gallery, use the approved picture as `reference.png` and run
   `node scripts/screen-gallery.mjs <screen>` to compare it with the before and after states.
   Correct failures and retest. Keep any proposed removal in place until explicitly authorised.

## Speed check for each screen change

The builder checks each row before the handoff. The reviewer checks it again in the diff and the browser's request list.

| Check | Rule |
|---|---|
| Requests | Count them on open and for each click. Send none per row, card or project. |
| Order | Start a read from the address (record ID, date). Wait for another read only when a price or permission gate needs it. |
| Loaded data | Filter, count and switch views on rows the screen already holds. |
| Query keys | Give a short read its own key. A short read and a full read never share one. |
| Closed parts | Read and load a drawer, picker or tab when it opens. |
| Saves | Wait only for the reads the next step shows. Send them together. |
| Database functions | Wrap `auth_org_id()`, `auth_role()` and `auth.uid()` in `(select ...)`. Use one set read, not a function call for each row. |
| Database timing | Time a new or changed function with production-size rows, at least six calls on one connection. The kept plan can start at the sixth call. |
| Scheduled jobs | Index the rows that are due. Do nothing when none are due. |

## Choosing field patterns

| Meaning | Use | Guardrails |
|---|---|---|
| Short fixed vocabulary | A labeled select or radio group from the governed options. | Do not accept a typed value as a new business term. Keep a legitimate “none” choice explicit. |
| Growing or searchable record set | The shared searchable picker. Search familiar names and optional codes; show permitted context such as site or parent, then persist the stable record identity. | Disambiguate similar names, filter to the user's permitted choices, announce loading/no-match/failure, support retry and keyboard selection. Preserve the selected identity when results refresh. |
| Derived unit or currency | Show the unit or governing currency beside the amount after its source has loaded. | Never ask someone to type a derived unit/currency or save a loading placeholder. Preserve the transaction's existing currency when editing. Distinguish an unavailable source from a true zero and never silently convert or relabel. |
| Legitimate narrative | A text field for a reason, note or external description when no controlled vocabulary governs it. | If a governed category matters, pair that choice with optional narrative detail. Do not replace an identity, status, unit or currency rule with free text. |

Run `node scripts/check-field-bindings.mjs --changed <rev>` on a screen change. It reads each control's stored key, options source and stored value. An `invalid` result is fixed before review. An `advisory` or `unknown` result goes to the screen owner. Rules and commands: [field binding check](field-bindings.md).

Use the same meaning in English and Indonesian, both themes and all supported input methods. Labels
and errors remain visible, keyboard focus and arrows work, phone inputs use readable text, and touch
targets meet the screen rules. A business rule change needs its domain owner. A waiver of a visual
requirement needs the product owner's explicit decision. Record its scope and reason privately.

## Verified example of route-scoped code

At the recorded base, `ExecutiveDashboard.tsx` uses `React.lazy` for `CompanyDashboard` and
`EngineerDashboard`, and `PMDashboard.tsx` uses `React.lazy` for the plan/actual chart.
`pages/Companies.tsx` imports neither Recharts nor the dashboard component. This confirms that a
shared chart style can remain reusable while its heavy implementation stays behind its route or
section. A runtime change still needs the matching production-manifest and cold/repeat evidence
under #3526 and #3534.
