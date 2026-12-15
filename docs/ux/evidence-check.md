# UX evidence check

`node scripts/check-ux-evidence.mjs <evidence.json>` decides whether a UX claim has usable evidence.
It reads one file, runs `git diff` locally, and prints JSON. It exits 1 when any claim is rejected or a
confirmed regression blocks the change. It uses no network, browser or model. Keep the evidence file and
its pictures in `docs/private/`, never in `pmo-portal/`.

## Where it runs

| Place | What it does |
|---|---|
| `scripts/accept-work.sh` | A branch that changes a UI file (`pages/`, `App.tsx`, `src/components/`, CSS, not tests) must add `UX-Evidence: <path>` beside its `Proof:` line, or it is refused. The check runs on the merged tree, requires every changed UI file to appear in a claim's `files`, and undoes the merge when it fails. A branch with no UI change is unchanged. |
| `scripts/screen-gallery.mjs` | Every screen folder needs an `evidence.json` and it must pass before the page is built. `LOOK_PROOF_DIR` replaces the folder (used by tests). |
| Handover | List the changed set under `expected`. |
| #3575 | List the whole eligible inventory under `expected`. |

## Input

```json
{ "roles": ["Admin"], "expected": [{"surface":"list","state":"default","role":"Admin"}],
  "shared": {"picker": "v1"}, "regressions": [{"route":"/x","confirmed":true,"knownBaseline":false}],
  "claims": [{ "ticket":"#1","module":"Projects","surface":"list","state":"default","role":"Admin",
    "requirement":"R9","result":"passed","evidence":"proof/list.json","revision":"<commit>",
    "files":["pmo-portal/pages/Projects.tsx"],"kind":"nonvisual" }] }
```

Paths in the file resolve beside the evidence file. `kind` is `nonvisual`, `visual`, `redesign` or `assets`.

`expected` is the authoritative list. Each entry names `module`, `surface`, `state`, `role` and `requirement`
(an entry from the #3552 inventory works: `surfaceId` reads as `surface`, a missing `state` as `default`).
Every entry needs its own claim, so a passed R9 never covers a missing R1. Empty input, no `expected`
or no `claims` is rejected (`problems`). Record `revision` as the last commit that changed the tested
files, not the final evidence commit.

| Rule | Reason code |
|---|---|
| A field is missing or a placeholder | `missing_<field>` |
| An `expected` entry has no claim | `missing_claim` |
| A changed UI file is in no claim's `files` | `changed_file_unclaimed:<file>` |
| The role is not in `roles` | `unknown_role` |
| `result` is not `passed` | `requirement_failed`, `untested` |
| A listed file differs from the tested `revision` | `stale_files_changed_since_tested_revision` |
| The evidence file is missing or empty | `evidence_file_missing_or_empty` |
| `shared.{id,version}` differs from the current version, or the consumer has no own `data`, `role`, `visible` | `shared_version_changed`, `shared_consumer_proof_missing` |
| A confirmed regression in any route | `blocking` (a known baseline miss is listed under `gaps`, #3182) |

**Staleness is by content, not HEAD.** The check compares only the claim's `files` with its tested
revision. Merging an unrelated branch leaves the claim valid. List every dependency file, shared parts
included, so a changed dependency makes each consumer stale.

**Redesign.** Needs `before`, `after`, `phone`, a live `https://reui.io/` reference, `retained` functions
that each passed, and an `audit` with a file, five scores (accessibility, performance, theming, responsive,
integrity) from 0 to 4, a matching `total`, findings with impact, severity and status, `verdict: "pass"`
and `retest` of `done` or `not needed`. An open P0 or P1 is rejected. A failed retained function is
rejected whatever the total. The check does not judge the design. A person does that.

**No owner step for conforming work.** A claim with complete current evidence passes with no owner response,
review field or signature. Only a waiver of an actual requirement needs the exception below.

**Runtime assets.** Needs `imports`, `consumers`, `baseline`, `candidate`, `regression: "none"` and
`measured` against the #3526 limits: 20 pairs, repeat p95 2,000 ms, cold p95 3,500 ms, 300,000 shell JS
bytes (plus `routeAllowance`), 45 scripts, 100,000 CSS and language bytes, 0 refetched unchanged JS,
8 repeat and 15 cold reads. Set `outstanding` instead of `measured` to record a gap: it is listed under
#3182 as `unverified` and is never counted as verified. #3510 is not checked here.

**Exception.** `exception: {accepted:true, approvedBy, reason, decisionRef, revision, scope:{surface,state,role,requirement}}`
with the claim's revision and exactly the claim's scope waives a failed requirement (`requirement_failed`) and nothing else. Stale files, missing evidence, a wrong role,
a blank audit, an open P0 or P1 and a regression still block.

The tests are `scripts/check-ux-evidence.test.mjs`.
