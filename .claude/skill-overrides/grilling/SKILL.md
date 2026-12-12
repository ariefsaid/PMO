---
name: grilling
description: "Grill the user relentlessly about a plan, decision, or idea until intent is clear. Covers grill-me, grill-with-docs (records terms in the glossary and decisions as ADRs through domain-modeling), interview-me and idea-refine. Use when the user wants to stress-test their thinking, says 'grill' or 'interview me', wants an idea refined, or when an ask is underspecified (who, why, success, binding constraint) and you'd otherwise fill gaps silently, e.g. \"build me X\" before any plan, spec or code exists."
---

Interview the user relentlessly until you reach a shared understanding. Needs a live user: in non-interactive runs (CI, `/loop`), flag the underspecified ask as a blocker instead. Skip for unambiguous or mechanical asks.

Start with one line: `HYPOTHESIS:` your read of what they want, plus `CONFIDENCE: ~N%`, with what's missing if below ~70%.

Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

Format a round like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

➡️ <your recommended answer>
```

Listen for "should want" answers: buzzwords ("scalable", "robust"), deferring to convention, "I should probably...". Probe with: "If you didn't have to justify this to anyone, what would you actually want?" Occasionally guess against your expectation so politeness can't rubber-stamp you.

Word each question so "yes" accepts your recommended answer.

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent with a fresh context window to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, nothing left silently assumed. Test: can you predict the user's answers to the next three questions? If not, keep going; if several rounds pass with no convergence, say so and ask to step back.

Then restate, line by line so they can correct it: Outcome, User, Why now, Success, Constraint, **Out of scope** (never skip). Only an explicit "yes" confirms. "Whatever you think", "sounds good", "sure, let's go" and silence are not: re-ask as a concrete two-way choice. On yes, stop your turn: no tools, no downstream work. Offer next steps (save the intent, write a spec) and let them pick.

When the plan uses a domain term or touches a past ruling, also call the Skill tool with `domain-modeling`. It records the term in `docs/glossary.md` and the decision in `docs/adr/`.
