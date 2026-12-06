---
name: implement
description: "Implement a piece of work from a ticket, a set of tickets, or a whole spec. One ticket: build it test-first, review it, commit. A spec with tickets (the former implement-spec): run implementer subagents across the ready tickets in parallel and land everything on one integration branch."
disable-model-invocation: true
---

Implement the work described by the user in the spec or tickets.

If the user passes a spec that has tickets, read [spec-mode.md](spec-mode.md) and follow it in place of the steps below.

If the user passes a ticket reference, fetch it from the issue tracker and state its title before starting. If the reference is ambiguous, ask.

Call the Skill tool with "tdd" where possible, at pre-agreed seams.

Run typechecking regularly, single test files regularly, and the full test suite once at the end.

Once done, commit your work to the current branch.

Then call the Skill tool with "code-review-and-quality" to review the work. Commit any fixes on top.
