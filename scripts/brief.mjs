#!/usr/bin/env node
/**
 * Writes a worker's brief from the tracker, so every fact in it comes from a query and every brief
 * ends with the same limits and the same way to hand work back (7 Dec 2026: a hand-written brief
 * said "about twenty tickets" where the tracker had 144).
 *
 *   node scripts/brief.mjs <issue> [<issue> ...]     → the brief, on stdout
 * Refuses an issue that is closed or labelled as a decision: those are the owner's, not a worker's.
 */
import { execFileSync } from 'node:child_process';

/** Why this issue cannot go to a worker, or '' when it can. */
export const refusal = (issue) =>
  issue.state !== 'OPEN' ? 'is closed' : issue.labels.some((l) => l.name === 'delivery:decision') ? 'is a decision for the owner' : '';

const TAIL = `
## Limits
- Work in your own worktree off \`origin/dev\`. Commit locally. Open no pull request. The one push allowed is to a branch named \`box/<topic>\`, so the test box can fetch your commits (\`scripts/test-box.sh box/<topic> ...\`).
- On this machine run at most one browser journey, once. Repeats and groups of journeys run on the test box.
- Do not close, comment on or relabel an issue. Name each such action in your report; the coordinating session does it after it checks your work.
- Unit tests and typecheck run through \`scripts/with-test-lock.sh\`, database commands through \`scripts/with-db-lock.sh\`, browser tests through \`scripts/e2e-local.sh\`.
- A ticket that needs a migration, a permission change or a money rule stops there: report what you found.

## Hand back
- Your last commit message for each ticket carries one line: \`Proof: <a command that exits 0 only when this work holds>\`. A proof that needs a browser runs on the test box: \`scripts/test-box.sh box/<topic> e2e <spec>\`, never on this machine. Run it yourself first. \`scripts/accept-work.sh\` runs it again before your branch joins the batch, and refuses a branch without one.
- A change to a screen also passes the app-wide checks before you report: \`npx vitest run src/components/ui/__tests__\` and every journey \`node scripts/affected-e2e.mjs --base origin/dev\` lists (7 Dec: four failures showed only on the merged batch).
- Report one table: ticket, cause, what changed, the Proof command, and any action you propose on the tracker.
`;

if (process.argv.includes('--self-test')) {
  const ok = (c, m) => { if (!c) { console.error(`brief self-test: ${m}`); process.exit(1); } };
  ok(refusal({ state: 'OPEN', labels: [{ name: 'delivery:build' }] }) === '', 'an open build ticket passes');
  ok(refusal({ state: 'CLOSED', labels: [] }) !== '', 'a closed ticket is refused');
  ok(refusal({ state: 'OPEN', labels: [{ name: 'delivery:decision' }] }) !== '', 'a decision is refused');
  console.log('brief self-test: ok');
  process.exit(0);
}

const numbers = process.argv.slice(2);
if (!numbers.length) { console.error('usage: node scripts/brief.mjs <issue> [<issue> ...]'); process.exit(2); }
const issues = numbers.map((n) => JSON.parse(execFileSync('gh', ['issue', 'view', n, '--json', 'number,title,state,labels,url,body'], { encoding: 'utf8' })));
const refused = issues.map((i) => [i, refusal(i)]).filter(([, why]) => why);
if (refused.length) { for (const [i, why] of refused) console.error(`brief: #${i.number} ${why}: ${i.title}`); process.exit(1); }

console.log(`# Task: ${issues.length} ticket${issues.length > 1 ? 's' : ''}\n\nRead each ticket in full with \`gh issue view <number>\` before you start.\n`);
for (const i of issues) console.log(`## ${i.number}: ${i.title}\n${i.url}\nLabels: ${i.labels.map((l) => l.name).join(', ') || 'none'}\n\n${i.body.split('\n').slice(0, 12).join('\n')}\n`);
console.log(TAIL);
