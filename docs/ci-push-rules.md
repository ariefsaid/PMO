# Before you push a branch

`scripts/prove.sh` runs the fast checks on your commit and stamps it when every one passes.
`.githooks/pre-push` refuses a push without the stamp. CI is the full proof (owner, 10 Dec 2026). A
fourth CI round on one branch is refused without the owner's quoted OK.

| Step | Command | What it does |
|---|---|---|
| Fast checks | `scripts/prove.sh` | Runs guards, typecheck and both lints. Every step runs after a red, and the end lists every red. Unit tests: the worker runs its own, CI runs them all. |
| Browser journeys | `scripts/prove.sh --box` | Runs the journeys the diff reaches on the test box, at the same time as CI. CI runs no browser test on a pull request to `dev`. It pushes its own `box/` branch, which starts no CI. |

1. **Every round shows every red.** Each CI step runs after an earlier red. Let the round and the box run
   finish, then fix the whole list in one push.
2. **Database change:** CI's `pgtap` job runs every pgTAP file, the isolation proof and the rollback harnesses.
   A red in one step no longer hides the next.
3. **Two or three rounds.** Round 1 finds the reds, round 2 fixes them. A task still red in round 2 comes out of
   the batch in round 3.
4. **Merge to `dev` when CI is green** (owner, 11 Dec 2026). Merge without asking. A browser journey that is
   red on the test box does not hold the merge: its fix goes into the next batch. Merging to `main` needs the
   owner's word. A new journey is run once in a browser before `dev`.
5. **Red run:** state the root cause from the log or the trace before any fix. A fix that does not explain the
   failure is rejected. Then ask what else the same cause, or the same unrun step, could hide, and prove that too.
6. **Second red run on one branch, any cause:** the change that keeps failing comes out of the batch. Do not
   patch a third time.
7. **One branch open to `dev` at a time.** New work joins the open branch or waits for the next batch
   (`docs/burst.md`); the hook refuses a second one without the owner's quoted OK.
8. **One push per round.** Never push while the branch's CI is running. Batch fixes; no rerun without a change.
9. **A new test is proven like code:** it has run and passed where CI runs it, or it is not ready.

Fourth round: `CI_ROUND_OK="<the owner's words>" git push ...` after the owner has agreed to it for this branch.

Hotfix: a `hotfix/` branch pushed with `HOTFIX_OK="<the owner's words>" git push ...` needs no proof stamp, and another open
pull request does not block it. Its pull request goes to `main`, and that CI run is its proof (owner, 14 Dec 2026).
