# Screen-owner workflow

This is the current sequence for a screen change. The design sources have distinct jobs:

| Source | Authority |
|---|---|
| [`DESIGN.md`](../../DESIGN.md) | Shared visual identity and tokens. The source values are in `pmo-portal/index.css`. |
| [`screen-rules.md`](screen-rules.md) | Required information, field meaning, interaction and responsive behaviour. |
| [`ui-catalog.md`](../ui-catalog.md) | Existing parts, blocks, templates and their examples. |
| [`chief-of-staff/ux-delivery.md`](../../.claude/skill-overrides/chief-of-staff/ux-delivery.md) | Programme coordination and acceptance handoff. |
| [`restructure`](../../.claude/skill-overrides/restructure/SKILL.md) | Detailed composition and rendered review steps for redesigns. |

When wording differs, use the source that owns that decision: tokens come from `DESIGN.md`, screen
behaviour from the screen rules, library choices from the catalog, and task order from this workflow
and the linked restructure skill. Preserve app behaviour, access and the owner-approved scope in all
cases. Generic skill guidance does not replace these project decisions.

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
   and follow-up. The coordinator accepts shared designs and local adaptations that meet #3551
   without waiting for owner feedback. Provide the private gallery for optional inspection.
   Correct failures and retest. Keep any proposed removal in place until explicitly authorised.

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
