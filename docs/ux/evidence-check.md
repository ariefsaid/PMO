# UX evidence check

`node scripts/check-ux-evidence.mjs <evidence.json>` decides whether a UX claim has usable evidence.
It reads one file, runs `git diff` locally, and prints JSON. It exits 1 when any claim is rejected or a
confirmed regression blocks the change. It uses no network, browser or model. Keep the evidence file and
its pictures in `docs/private/`, never in `pmo-portal/`.

## Where it runs

| Place | What it does |
|---|---|
| `scripts/accept-work.sh` | A branch that changes a UI file (`pages/`, `App.tsx`, `src/components/`, CSS, not tests) must add `UX-Evidence: <path>` beside its `Proof:` line, or it is refused. The check runs on the merged tree, checks coverage of every changed UI file, and undoes the merge when it fails. A branch with no UI change is unchanged. |
| `scripts/screen-gallery.mjs` | Each representative screen type or exception needs an `evidence.json` and it must pass before the page is built. `LOOK_PROOF_DIR` replaces the folder (used by tests). |
| Handover | List the changed set under `expected`. |
| #3575 | List the whole eligible inventory under `expected`. |

## Input

```json
{ "roles": ["Admin"], "expected": [{"module":"Projects","surface":"list","state":"default","role":"Admin","requirement":"R9"}],
  "shared": {"picker": "v1"}, "regressions": [{"route":"/x","confirmed":true,"knownBaseline":false}],
  "claims": [{ "ticket":"#1","module":"Projects","surface":"list","state":"default","role":"Admin",
    "requirement":"R9","result":"passed","evidence":"proof/list.json","revision":"<commit>",
    "files":["pmo-portal/pages/Projects.tsx"],"kind":"nonvisual" }] }
```

Paths in the file resolve beside the evidence file. `kind` is `nonvisual`, `visual`, `redesign` or `assets`.

`expected` is the authoritative list. Each entry names `module`, `surface`, `state`, `role` and `requirement`
(an entry from the #3552 inventory works: `surfaceId` reads as `surface`, a missing `state` as `default`).
Every entry needs a direct claim or a matching scan row. R9 cannot cover a missing R1. Empty input, no `expected`
or no `claims` is rejected (`problems`). Record `revision` as the last commit that changed the tested
files, not the final evidence commit.

| Rule | Reason code |
|---|---|
| A field is missing or a placeholder | `missing_<field>` |
| An `expected` entry has no claim | `missing_claim` |
| A changed UI file has no direct or scanned coverage | `changed_file_unclaimed:<file>` |
| The role is not in `roles` | `unknown_role` |
| `result` is not `passed` | `requirement_failed`, `untested` |
| A listed file differs from the tested `revision` | `stale_files_changed_since_tested_revision` |
| The evidence file is missing or empty | `evidence_file_missing_or_empty` |
| `shared.{id,version}` differs from the current version, or the consumer has no own `data`, `role`, `visible` | `shared_version_changed`, `shared_consumer_proof_missing` |
| A confirmed regression in any route | `blocking` (a known baseline miss is listed under `gaps`, #3182) |

**Staleness is by content, not HEAD.** The check compares only the claim's `files` with its tested
revision. Merging an unrelated branch leaves the claim valid. List every dependency file, shared parts
included, so a changed dependency makes each consumer stale.

## Shared evidence for #3551

Test the shared part once. Use a single browser journey per role job and one independently reviewed
comparison against live ReUI per screen type. Store the representative as a visual or redesign
claim. The use scan replaces individual reports for equivalent bindings only.

1. Put the tested component version in `shared`, for example `{"picker":"v1"}`. Add a `part` to
   the tested claim, with the exact fields below. List the implementation and dependencies in
   the claim's `files`.
2. From the inventory, put the required part fields and relative `file` under `binding` on
   each expected use. Include its module, surface, state, role and requirement as usual.
3. Provide the independent observed results in `scan` with a tested git `revision`, a private
   `evidence` file and `rows`. Each row has the five scope fields, the observed part fields and
   `file` at top level. Include wrappers in the source dependencies. Use a separate surface
   or state for distinct fields. Give an unresolved or exceptional use its own focused claim.

```json
{"id":"picker","version":"v1","behaviour":"select-one","source":"allowedProjects","stored":"projectId","options":"optional"}
```

The validator matches the three records. It reports `via: "scan"` for equivalent uses and refuses
stale files, unknown or duplicate rows and mismatched role, source, value or options. The scan
producer must trace the binding, including indirect uses. A component name alone cannot establish
the value saved. Keep independent write-boundary checks. Reuse never waives a failed requirement.

**Redesign.** Needs `before`, `after`, `phone`, a live `https://reui.io/` reference, `retained` functions
that each passed, and an `audit` with a file, five scores (accessibility, performance, theming, responsive,
integrity) from 0 to 4, a matching `total`, findings with impact, severity and status, `verdict: "pass"`
and `retest` of `done` or `not needed`. An open P0 or P1 is rejected. A failed retained function is
rejected whatever the total. The check does not judge the design. A person does that.

**Approved design.** Before implementation, the designer records the approved target and
the original capabilities to preserve on the matching `expected` entry. Keep that entry
independent of the builder's `claims`. Attach the actual decision reference. For example,

```json
{"module":"Users","surface":"list","state":"default","role":"Admin","requirement":"R9",
 "design":{"target":"reference.png","approvalRef":"decision-7",
           "capabilities":["filters","column chooser","rows per page"]}}
```

Each redesign needs this entry. Put the approved picture in the target file. Keep the live
library URL in `redesign.reference`. The check requires the picture, a decision reference and
a nonempty inventory. Each name needs a passing `redesign.retained` result. A visual claim
cannot replace a required redesign. Keep moved items in the inventory and exercise their
destinations. Record an explicitly authorised removal separately before changing the inventory.
A fresh reviewer checks the actual approval, original scope, rendered result and the job.
This check cannot authenticate a decision or judge placement. Approval of the target grants
no waiver. Reuse shared evidence within the approved scope.

**Development budgets.** Set `assets.stage` to `development` and omit the four timing fields
`test`, `pairs`, `coldP95` and `repeatP95` from `measured`. All byte, script and read limits
still apply. A valid budget check leaves timing unverified. Record timing in one consolidated
release candidate campaign under #3526 and #3534 using the full shape below.

**Runtime assets** (`kind: "assets"`). Needs `imports`, `consumers`, `baseline`, `candidate`, `regression: "none"`,
a `route` and `measured`. Limits are fixed in the script (#3526). No field of the input can raise one:
`routeAllowance`, `allowance`, `ceiling`, `ceilingBytes` and `limits` are rejected.

```json
"assets": { "route": "procurement", "imports": ["src/lib/x.ts"], "consumers": ["/procurement"],
  "baseline": "<release or revision>", "candidate": "<revision>", "regression": "none",
  "measured": {
    "test": { "users": 100, "device": "old-phone", "network": "4g" },
    "pairs": 20, "coldP95": 3400, "repeatP95": 1900,
    "shellJsBytes": 290000, "totalJsBytes": 470000, "scripts": 44, "cssLangBytes": 95000, "reloadJsBytes": 0,
    "reads": { "cold": { "content": 8, "scroll": 15 }, "repeat": { "content": 8, "scroll": 15 } } } }
```

| Rule | Reason code |
|---|---|
| Not the 100-user old-phone 4G test | `assets_test_not_100_user_old_phone_4g` |
| Fewer than 20 valid matched cold and repeat pairs | `assets_sample_below_20_pairs` |
| A value is missing, null, a string, negative or not finite, or a count is not whole | `assets_measured_invalid:<field>` |
| Useful content p95 over 2,000 ms repeat or 3,500 ms cold | `assets_repeat_p95_over_2000ms`, `assets_cold_p95_over_3500ms` |
| Shared signed-in shell over 300,000 JS bytes (no allowance) | `assets_shell_js_over_300000` |
| Total JS (shell included) over the route ceiling, or 480,000 for any other route | `assets_total_js_over_ceiling:<limit>` |
| Shell bytes larger than the total | `assets_shell_js_exceeds_total` |
| Over 45 scripts, or 100,000 CSS and language bytes together | `assets_scripts_over_45`, `assets_css_lang_over_100000` |
| Unchanged immutable JS fetched again on reload | `assets_unchanged_js_refetched` |
| Reads over 8 through first content or 15 through scroll, **cold and repeat alike** | `assets_reads_<cold or repeat>_<content or scroll>_over_<8 or 15>` |
| Scroll reads below content reads (the count is cumulative) | `assets_reads_<mode>_scroll_below_content` |

Route ceilings (total JS, shared shell included): procurement 480,000, tasks 480,000, activity 400,000,
overview 450,000, contract 480,000, budget 440,000, orders 460,000, materials 430,000, documents 440,000,
issues 430,000. An unlisted or missing `route` gets 480,000. Set `outstanding` (and omit `measured`) to
record a gap: it is listed under #3182 as `unverified` and never counts as verified. If `measured` is
also present it is still checked, and any failure rejects the claim. #3510 is not checked here.

**Exception.** `exception: {accepted:true, approvedBy, reason, decisionRef, revision, scope:{surface,state,role,requirement}}`
with the claim's revision and exactly the claim's scope waives a failed requirement (`requirement_failed`) and nothing else. Stale files, missing evidence, a wrong role,
a blank audit, an open P0 or P1 and a regression still block.

The tests are `scripts/check-ux-evidence.test.mjs`.
