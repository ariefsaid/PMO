---
name: ask-matt
description: Find a supporting engineering tool. PMO planning, delivery and screen work route through /bmad.
disable-model-invocation: true
---

# Ask Matt

For PMO planning, delivery and screen work, use `/bmad`. This guide selects supporting
engineering tools within that workflow. Use a fresh chat for each BMad specialist.
Read the selected skill's instructions before recommending it.

For a bug, slow page or failing check, use `diagnosing-bugs` before a fix.
For a screen, follow [the PMO workflow](../../../docs/ux/screen-workflow.md).
For a specific engineering technique, use the relevant tool below.

## Codebase health

Not feature work, just upkeep.

- **The `/codebase-design` audit** (its `audit.md`, run only when the owner asks) runs whenever you have a spare moment to keep the codebase good for agents to operate in. It surfaces **deepening opportunities**; picking one _generates an idea_ you can take into the main flow at `/grilling`. It's the survey that finds the candidates; **`/codebase-design`** (below) is the bench you design the chosen one on.

## Vocabulary underneath

Two model-invoked references that run *beneath* the other skills, each the single source of truth for its vocabulary. Reach for them directly when the **words**, not the process, are the problem; or let the skills above pull them in.

- **`/domain-modeling`**: sharpen the project's *domain* language: challenge a fuzzy term, resolve an overloaded word ("account" doing three jobs), record a hard-to-reverse decision as an ADR. It's the active discipline `/grilling` drives to keep `docs/glossary.md` a clean glossary.
- **`/codebase-design`** is the deep-module vocabulary (module, interface, depth, seam, adapter, leverage, locality) for designing a module's *shape*: a lot of behaviour behind a small interface at a clean seam. `/tdd` and the `/codebase-design` audit both speak it.

## Phase boundaries

Use a fresh chat at every BMad specialist handoff. Within one specialist session, a **phase** is a chunk of work inside a session: the grilling, the implementation, the QA. At the **boundary** between two of them you have five options, and picking between them is the fuzziest decision in this whole map:

- **Continue**: stay put. Costs nothing, loses nothing.
- **`/clear`**: empty the window, when nothing here matters to what's next.
- **`/handoff`** writes a portable markdown file. Narrow: only for a **new harness**, a **new directory**, a **colleague**, or forking a side task **mid-phase**. What it buys is portability.
- **Subagent**: send a tightly-scoped task to its own window and get a report back.
- **`/compact`** compresses this context and seeds a fresh session with it. The **default**, at the bottom of the tree rather than the first reach.

Read [PHASE-BOUNDARIES.md](PHASE-BOUNDARIES.md) for the ordered tree: the five questions, the reasoning behind each branch, and why the primary-source cost makes **Continue** the one to rule out first. Make the decision **at** a boundary; mid-phase, continue or split the rest into subagents.

## Standalone

Use these when the current task calls for them.

- **`/grilling`** is the interview primitive itself: rounds, the frontier, facts are the agent's job and decisions are yours. `/triage`, `/wayfinder` and the `/codebase-design` audit all run it internally.
- **`/prototype`** is a small, throwaway program that answers one design question: does this state model feel right, or what should this UI look like. Throwaway is a constraint on how the code is written, not a promise to destroy it: the answer folds into the real code, and the prototype itself is kept as a **primary source** on a `prototype/<name>` branch out of main, pointed at from the implementation issue. It's the detour in step 2 of the main flow, but reach for it any time a design question is hard to settle on paper.
- **`/research`**: delegate reading legwork to a **background agent**: it investigates a question against **primary sources**, then leaves a cited Markdown file in the repo. Keep working while it reads. The file it produces is something to take *into* the main flow at `/grilling`, since research feeds the thinking rather than replacing it.
- **`/to-questionnaire`** comes in when the thing blocking you isn't in your head or the codebase but in **someone else's**, and it writes them a questionnaire to fill in. It's the inverse of `/grilling`: instead of interviewing you about the subject, it interviews you about the **send** (who it's going to, what you need back) and aims the questions at the gap. What comes back is material for `/grilling` or `/to-spec`.
- **`/wizard`** is for the steps only a **human** can take: provisioning infrastructure, setting up credentials or CI secrets, clicking through an unfamiliar third-party dashboard, running a one-off migration or cutover. It generates an interactive bash script that opens each URL, captures each value, and writes it into `.env` and GitHub secrets, so the procedure stops being something you re-explain to an agent every time. Model-invoked, so the agent reaches for it the moment it hits a wall only you can pass. If the agent could just do it itself, it should; this is for where a human is genuinely in the loop.
- **`/wait-what`** is the corrective for a message that didn't land. Use it mid-conversation, inside any other skill, and the agent re-pitches what it just said with the context you were missing, in plain English, using the `docs/glossary.md` vocabulary. It works after the fact; `/grilling` is the upfront cure, because a shared language agreed early is what stops the jargon arriving at all.
- **`/teach`**: learn a concept over multiple sessions, using the current directory as a stateful workspace.
- **`/writing-for-agents`** is the reference for writing documents agents consume: skills, AGENTS.md, pointed-at docs.

## Precondition

The issue tracker, the triage labels and the domain docs are described in `docs/agents/`.

## Also in this repo

- **Getting work to `dev`**: follow the batching rules and exceptions in `AGENTS.md` and `docs/burst.md`. `/pr` shapes the batch's pull request body.
- **`/technical-writing`**: the standard for text a person reads: docs, PR bodies, issues. It carries the slop patterns and Simplified Technical English as side files.
- **`/verification-skill`**: builds and maintains a scripted "drive the app and prove it" skill for this project.
- **`/recall`**: rebuilds your recent working context on a topic from past sessions and the shared record. Model-invoked, so "catch me up on X" reaches it.
- **`/arena`**: several candidates attempt one task in parallel; you pick a base and graft the best parts of the rest.
- **Screens**: Sally (`bmad-agent-ux-designer`) owns UX decisions. Use `friction-walk` as supporting evidence for a first-time journey.
