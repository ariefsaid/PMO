---
name: tdd
description: Test-driven development. Use when implementing or changing any logic, fixing a bug (reproduce with a failing test first), adding tests to existing code, or when the user mentions "red-green-refactor" or integration tests.
---

# Test-Driven Development

TDD is the red → green loop. This skill is the reference that makes that loop produce tests worth keeping: what a good test is, where tests go, the anti-patterns, and the rules of the loop. Every section applies on every cycle: consult them before and during the loop, not after.

When exploring the codebase, read `docs/glossary.md` (if it exists) so test names and interface vocabulary match the project's domain language, and respect ADRs in the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "user can checkout with valid cart" tells you exactly what capability exists, and it survives refactors because it doesn't care about internal structure.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) for mocking guidelines.

Discover how this repo builds and tests (CMake/UBT, Automation tests, CI, README) before the first test. Use its focused-test command in the loop and its full-suite command before finishing; never assume a default.

Keep the physics/sim core free of rendering-engine dependencies so it is testable on its own. Test it at that level; keep engine-coupled code thin.

## Seams: where tests go

A **seam** is the public boundary you test at: the interface where you observe behavior without reaching inside. Tests live at seams, never against internals.

**Test only at pre-agreed seams.** Before writing any test, write down the seams under test and confirm them with the user. No test is written at an unconfirmed seam. You can't test everything, so agreeing the seams up front is how testing effort lands on the critical paths and complex logic instead of every edge case.

Ask: "What's the public interface, and which seams should we test?" Give each proposed seam a one-line note on what it catches and what it misses.

When the shape of that interface is itself in question (how deep the module is, where the seam belongs, what the interface should expose), call the Skill tool with "codebase-design" for the vocabulary. It is the shared source of the module, interface, depth, seam, adapter, leverage and locality terms, and it is a reference to consult, not a session to run.

## Test levels

Mostly small, fast tests; fewer as scope grows (~80/15/5).

| Size | Constraints | Example |
|---|---|---|
| Small | one process, no I/O, no engine | physics step, math, state machines |
| Medium | localhost/files, no external services | subsystem integration, data loading |
| Large | full engine/editor, slow | critical end-to-end flows only |

Pure logic → small. Crosses a boundary (file system, engine API) → medium. Critical end-to-end flow → large, sparingly. If you liked it, put a test on it: refactors and migrations don't owe you bug-catching, your tests do.

## Writing tests

- **State, not interactions.** Assert outcomes, not which methods were called.
- **Arrange-Act-Assert**, one concept per test.
- **DAMP over DRY.** Each test tells a complete story without tracing shared helpers; duplication is fine if it aids reading.
- **Name as a spec**: "completing an already-completed task is a no-op", not "works".
- **Prefer real > fake > stub > mock.** Mock only where the real thing is slow, non-deterministic or uncontrollable. For crash/rollback behavior, exercise the real boundary: an injected exception is not process termination.
- **Isolated and deterministic.** Each test owns its setup and teardown; no timing or order dependence.

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private methods, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological**: the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth: a known-good literal, a worked example, the spec.
- **Testing third-party/framework code**, or snapshots nobody reviews. Test only your code.
- **Horizontal slicing**: writing all tests first, then all implementation. Bulk tests verify _imagined_ behavior: you test the _shape_ of things rather than user-facing behavior, the tests go insensitive to real changes, and you commit to test structure before understanding the implementation. Work in **vertical slices** instead: one test → one implementation → repeat, each test a **tracer bullet** that responds to what the last cycle taught you.

## Fixing bugs (Prove-It)

Don't start with the fix. Write a test that reproduces the bug and confirm it fails, then fix, confirm it passes, then run the full suite.

## Rules of the loop

- **Red before green.** Write the failing test first, then only enough code to pass it. Don't anticipate future tests or add speculative features.
- **One slice at a time.** One seam, one test, one minimal implementation per cycle.
- **Refactoring is not part of the loop.** It belongs to the review stage (see the `code-review-and-quality` skill), not the red → green implementation cycle.
- **Evidence over assertion.** "Seems right" is not done. Every new behavior has a test; bug fixes have a reproduction test that failed first; no skipped or disabled tests; the full suite passes via the repo's own command. Don't rerun an unchanged command for reassurance.

## Rationalizations

| Excuse | Reality |
|---|---|
| "I'll test after it works" | You won't, and after-the-fact tests pin implementation, not behavior. |
| "Too simple to test" | Simple code grows; the test documents intent. |
| "I tested it manually" | Manual checks don't persist. |
| "It's just a prototype" | Prototypes become production. |

Red flags: a test that passes on first run, a bug fix without a reproduction test, "all tests pass" with none run.
