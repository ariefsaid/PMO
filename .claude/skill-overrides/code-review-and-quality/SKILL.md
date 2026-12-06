---
name: code-review-and-quality
description: "Reviews a change before it is pushed or merged: a diff, a PR, a branch, or \"changes since X\", written by you, another agent or a person. Checks correctness, readability, architecture, security and performance, plus the repo's standards and the originating spec. Also holds the area guides: security hardening (sign-in, permissions, RLS, secrets, user input), performance optimization (slow queries, lists, renders), observability (logging, metrics, error reporting), code simplification, and doubt-driven checks of claims nobody ran. Use for any of those, even with no review asked."
---

# Code Review and Quality

Every change gets reviewed before merge. Five axes: correctness, readability, architecture, security, performance. Plus two checks reported separately: standards and spec.

**Approval standard:** approve when the change definitely improves overall code health, even if imperfect. Don't block because it isn't how you'd write it. If it improves the codebase and follows project conventions, approve.

## When to Use

- Before merging any PR or change
- After a feature, a refactor, or a bug fix (review the fix and its regression test)
- When another agent or model produced the code

## Area files

Read a file below only when its condition holds.

- **The change touches sign-in, permissions, RLS, tenancy, secrets or user input**: [security.md](security.md).
- **The change touches a query, a list, a render path or a page that loads data**: [performance.md](performance.md).
- **The change adds logging, metrics or error reporting**: [observability.md](observability.md).
- **The change works but reads as larger than its job**: [simplification.md](simplification.md).
- **A claim in the change or in your review rests on reasoning nobody ran**: [doubt.md](doubt.md).
- **The change touches a screen**: run the `impeccable` skill's audit for accessibility, and look at the rendered screen.

## The Five-Axis Review

### 1. Correctness

- Matches the spec or task requirements?
- Edge cases handled (null, empty, boundary values)? Error paths, not just the happy path?
- Tests pass, and test the right things?
- Off-by-one errors, race conditions, state inconsistencies?

### 2. Readability & Simplicity

Can another engineer understand it without the author explaining?

- Names descriptive and consistent with conventions? A name that doesn't reveal what the thing does or holds (`temp`, `data`, `result`) is a smell: rename, and if no honest name comes, the design is murky.
- Straightforward control flow? Any "clever" tricks to simplify?
- **Could this be done in fewer lines?** (1000 lines where 100 suffice is a failure)
- **Do abstractions earn their complexity?** Don't generalize until the third use case. Parameters, hooks or abstractions for needs the spec doesn't have (speculative generality): delete and inline back until a real need shows.
- Comments only for non-obvious intent.
- Dead code artifacts: no-op variables (`_unused`), backwards-compat shims, `// removed` comments?
- **New conditional bolted onto an unrelated flow?** A design smell, not a nit. Push it into its own helper, state, or policy.
- **Repeated conditionals on the same shape** (same `switch`/`if` cascade on one type in several places)? A missing model or dispatcher. Replace with polymorphism or one shared map. A "temporary" branch is usually permanent debt.

### 3. Architecture

- Follows existing patterns, or introduces a new one with justification?
- Clean module boundaries, dependencies flowing the right way, no cycles?
- Duplicated code (same logic shape in several hunks or files) that should be shared?
- Appropriate abstraction level (not over-engineered, not too coupled)?
- **Does this refactor reduce complexity or just relocate it?** Count the concepts a reader must hold. If unchanged, it isn't cleaner. Prefer restructuring that makes whole branches, modes, or layers disappear. Prefer deleting an abstraction to polishing it.
- **Feature-specific logic leaking into a shared module?** Keep logic in its owning layer, reuse the canonical helper rather than a near-duplicate, don't normalize drift.
- **Type boundaries explicit?** Question gratuitous casts, optionals, and silent fallbacks that paper over an unclear invariant.
- Other smells to check against the diff:
  - **Data clumps:** same few fields/params travel together. Bundle into one type.
  - **Primitive obsession:** a primitive or string stands in for a domain concept. Give it a small type.
  - **Feature envy:** a method uses another object's data more than its own. Move it onto that data.
  - **Shotgun surgery:** one logical change forces scattered edits across many files. Gather into one module.
  - **Divergent change:** one file edited for several unrelated reasons. Split so each module changes for one reason.
  - **Message chains:** long `a.b().c().d()` navigation. Hide the walk behind one method on the first object.
  - **Middle man:** a class/function that mostly delegates. Cut it, call the target directly.
  - **Refused bequest:** a subclass ignores or overrides most of what it inherits. Use composition.

Smells are judgement calls ("possible feature envy"), never hard violations. A documented repo standard that endorses the pattern wins; skip anything tooling already enforces.

### 4. Security

For detail see `references/shared/security-checklist.md` and `security.md`.

- Input validated and sanitized?
- Secrets kept out of code, logs, and version control?
- Auth checked where needed?
- Data from external sources (network, files, config, user content) treated as untrusted and validated at system boundaries before use?
- Dependencies from trusted sources, no known vulnerabilities?

### 5. Performance

For detail see `references/shared/performance-checklist.md` and `performance.md`.

- Unbounded loops or unconstrained data fetching?
- Synchronous operations that should be async?
- Large objects created in hot paths?

## Standards and Spec (reported separately)

A change can follow every standard and implement the wrong thing, or do what the issue asked and break conventions. Report each under its own heading. Don't merge or rerank across them; end with the worst issue per axis, not a single winner. Skip the spec part if no spec exists and say so.

- **Standards:** find every file documenting how code should be written (`CODING_STANDARDS.md`, `CONTRIBUTING.md` always count). Cite file and rule for each breach. The repo's documented standards override the generic smells above.
- **Spec:** find the spec: issue refs in commit messages, a path the user gave, or a file under `docs/`/`specs/` matching the branch. Else ask. Report requirements missing or partial, behaviour not asked for (scope creep), and requirements that look implemented but wrong. Quote the spec line per finding.

For a big diff, run the two as parallel sub-agents with fresh contexts so they don't pollute each other.

## Structural Remedies

When you flag a structural problem, propose the move, not just the problem:

- Replace a chain of conditionals with a typed model or explicit dispatcher.
- Collapse duplicate branches into one flow.
- Separate orchestration from business logic.
- Move feature-specific logic out of a shared module into its owner.
- Reuse the canonical helper instead of a bespoke near-duplicate.
- Make a type boundary explicit so downstream branching disappears.
- Delete a pass-through wrapper that adds indirection without clarifying the API.
- Extract a helper, or split a large file into focused modules.

Prefer the remedy that removes moving pieces over one that spreads them around.

## Change Sizing

```
~100 lines changed   → Good. Reviewable in one sitting.
~300 lines changed   → Acceptable if one logical change.
~1000 lines changed  → Too large. Split it.
```

**Watch file size too.** A small diff can push a file past ~1000 total lines (an inspection signal, not a hard cap). When a change materially grows an already-large file, ask whether to extract first. Decompose, then add.

**One change** = one self-contained modification, with its tests, that keeps the system working. One part of a feature, not the whole.

**Splitting strategies:** Stack (small change, next one on top; sequential dependencies), by file group (different reviewers), horizontal (shared code/stubs first, then consumers), vertical (smaller end-to-end slices).

**Large is acceptable** for whole-file deletions and automated refactors where the reviewer verifies intent only.

**Separate refactoring from feature work.** Both in one change is two changes. Small cleanups (renames) at reviewer discretion.

## Change Descriptions

Must stand alone in history. **First line:** short, imperative ("Delete the FizzBuzz RPC"), informative without the diff. **Body:** what and why, decisions not visible in code, links to bugs/benchmarks/designs, known shortcomings. **Anti-patterns:** "Fix bug," "Fix build," "Add patch," "Moving code from A to B," "Phase 1."

## Review Process

### Step 1: Understand the Context

What is this change for, which spec or task, what behaviour changes?

**Pin the range.** Use a fixed point (SHA, branch, tag, `main`, `HEAD~5`) from the user; ask if absent. Diff with `git diff <fixed-point>...HEAD` (three-dot: against merge-base) and list commits with `git log <fixed-point>..HEAD --oneline`. Confirm `git rev-parse <fixed-point>` resolves and the diff is non-empty before reviewing.

### Step 2: Review the Tests First

- Tests exist, test behaviour not implementation, cover edge cases, have descriptive names?
- Would they catch a regression? Answer by experiment: invert one condition the change adds (drop a negation, swap `&&` for `||`), run the suite, restore the file from a copy. A mutation that stays green is a finding: name the missing test case. For a project-wide mutation score see `constraint-driven-development`.

### Step 3: Review the Implementation

Per file: correctness (does it do what the test says?), readability, architecture, security, performance.

### Step 4: Categorize Findings

Before reporting, check each finding against the callers, guards and tests that reach the code; drop it if they rule it out. Label defects already in the base separately from regressions this change introduces. Zero findings is valid; don't invent one.

| Prefix | Meaning | Author Action |
|--------|---------|---------------|
| *(no prefix)* | Required change | Must address before merge |
| **Critical:** | Blocks merge | Security hole, data loss, broken functionality |
| **Nit:** | Minor, optional | May ignore |
| **Optional:** / **Consider:** | Suggestion | Not required |
| **FYI** | Informational | No action |

**Lead with what matters.** Order by leverage: correctness and security, then structural regressions and missed simplifications, then the rest. A few high-conviction comments beat a long list. One structural problem and ten nits: the structural problem is the review.

### Step 5: Verify the Verification

What tests ran, did the build pass, was it tested manually, any before/after comparison? Before running tests or probes yourself, confirm the checkout is clean and on the reviewed ref (`git status --short` empty, `git rev-parse HEAD` matches the PR head) and name that ref in the review. Uncommitted edits from another session can make the evidence describe code that isn't in the change.

## Dead Code Hygiene

After a refactor, list newly unreachable or unused code and **ask before deleting**: "Should I remove these now-unused elements: [list]?" Don't leave it, don't silently delete what you're unsure of.

## Review Speed

Slow reviews block teams. Respond within one business day at most; shortly after the request is the target. Prefer fast individual responses over quick final approval. Ask authors to split large changes rather than reviewing one massive changeset.

## Handling Disagreements

1. Technical facts and data override opinions.
2. Style guides are the authority on style.
3. Software design is judged on engineering principles, not preference.
4. Codebase consistency is acceptable if it doesn't degrade overall health.

**Don't accept "I'll clean it up later."** Require cleanup before merge unless it's a genuine emergency; otherwise require a filed bug, self-assigned.

## Honesty in Review

- **Don't rubber-stamp.** "LGTM" without evidence helps no one.
- **Don't soften real issues.** Calling a production bug a "minor concern" is dishonest.
- **Quantify** when possible ("adds ~2 ms per tick" beats "could be slow").
- **Push back** on clearly flawed approaches and propose alternatives. Sycophancy is a failure mode.
- **Accept override gracefully** when the author has full context. Comment on code, not people.

## Dependency Discipline

**Before adding a dependency (third-party library, plugin):** does the existing stack solve it? How large, how maintained, known vulnerabilities, compatible license? Prefer the standard library and existing utilities. Every dependency is a liability.

**Upgrading** is a code change like any other. Bulk "bump deps" changes are the riskiest.

1. **Read the changelog, not the version number.** A "patch" can change behaviour. For a major bump, read the migration notes.
2. **One dependency per change**, so a break and its revert are traceable.
3. **Let the tests decide:** green before and after. Thin coverage around the dependency is the real finding; add a test first.
4. **Mind the transitive graph:** review the lockfile/manifest diff, not just the top-level bump.
5. **Keep the lockfile honest:** commit it, review its diff, never hand-edit.

For audit triage and supply-chain risk, see `security.md`.

## See Also

- `references/shared/security-checklist.md`
- `references/shared/performance-checklist.md`

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "It works, that's good enough" | Unreadable, insecure, or badly structured working code compounds as debt. |
| "I wrote it, so I know it's correct" | Authors are blind to their own assumptions. |
| "We'll clean it up later" | Later never comes. Require cleanup before merge. |
| "AI-generated code is probably fine" | It needs more scrutiny: confident and plausible even when wrong. |
| "The tests pass, so it's good" | Tests don't catch architecture, security, or readability problems. |
| "The refactor makes it cleaner" | Relocating complexity isn't reducing it. Look for the version where branches disappear. |
| "It's only a small addition to this file" | Small diffs still bloat files and bolt branches onto unrelated flows. Judge the resulting structure. |
| "It's just a version bump" | A bump is a behaviour change you didn't write. Read the changelog. |
| "I'll upgrade everything in one PR" | A bulk bump hides which package broke the build. |

## Red Flags

- Merged without review, or review that only checks tests pass
- "LGTM" without evidence; comments without severity labels
- Security-sensitive changes without security-focused review
- PRs too big to review properly
- Bug fix without a regression test
- Accepting "I'll fix it later"
- A refactor that moves code without reducing concepts; a file grown instead of decomposed
- New conditionals scattered into unrelated paths; a near-duplicate of a canonical helper; feature logic in a shared module
- Bulk dependency bump without per-package changelog review; hand-edited or unreviewed lockfile

## Verification

- [ ] All Critical issues resolved
- [ ] All Required (no-prefix) changes resolved or explicitly deferred with justification
- [ ] Tests pass, build succeeds
- [ ] Verification story documented (what changed, how verified)
- [ ] Dependency upgrades checked against changelog, isolated per package, green suite, lockfile diff reviewed

**Presumptive blockers:** surface and propose the simpler design for each; escalate to Required only when the change actively makes structure worse: a refactor that relocates complexity; a file pushed past the size boundary with no decomposition; feature logic in a shared module; a near-duplicate of a canonical helper; a silent fallback hiding an unclear invariant.
