#!/usr/bin/env node
/**
 * Writes a worker's brief from the tracker, so every fact in it comes from a query and every brief
 * ends with the same limits and the same way to hand work back (7 Dec 2026: a hand-written brief
 * said "about twenty tickets" where the tracker had 144).
 *
 *   node scripts/brief.mjs [--kind field|redesign|analytics|nonvisual] [--runtime] <issue> [<issue> ...]
 *   node scripts/brief.mjs --route <report-file> [--ui] [--shared]   → where the coordinator sends a report
 * The full ticket body is printed once. Refuses an issue that is closed, a decision, claimed or blocked.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Why this issue cannot go to a worker, or '' when it can. */
export const refusal = (issue) =>
  issue.state !== 'OPEN' ? 'is closed'
  : issue.labels.some((l) => l.name === 'delivery:decision') ? 'is a decision for the owner'
  : issue.assignees?.length ? `is claimed by ${issue.assignees.map((a) => a.login).join(', ')}`
  : issue.blockers?.length ? `has open blockers ${issue.blockers.map((n) => `#${n}`).join(', ')}`
  : '';

const SCREEN = `Minimal code on a screen means compose a vendored or shared component (\`docs/ui-catalog.md\`). A hand-written control, table or layout is the over-build.
Work that follows the shared rules needs no owner reply: build it, then hand it to the coordinator to verify. A removal needs the owner's words naming the feature. Keep the feature until then.`;

/** What each kind of brief adds. Every kind states the same eight headings. */
export const KINDS = {
  field: { skills: '`tdd`; `docs/ux/screen-rules.md` for the field meaning.', evidence: 'A test that signs in as the role and fills the field, plus `UX-Evidence: <path>` (kind `visual`, `docs/ux/evidence-check.md`).', screen: true },
  redesign: { skills: '`restructure`, `tdd`, `impeccable`.', evidence: 'Live ReUI reference (a https://reui.io/ link), before, after and phone pictures, the five Impeccable dimensions (accessibility, performance, theming, responsive, integrity) scored 0 to 4, retained functions, and `UX-Evidence: <path>` (kind `redesign`).', screen: true },
  analytics: { skills: '`tdd`.', evidence: 'A test that each event fires exactly once per action and carries no personal data or token. No screen review.', screen: false },
  nonvisual: { skills: '`tdd`.', evidence: 'The unit test and the \`Proof:\` command. No screen review.', screen: false },
};

const RUNTIME = 'Shared runtime code: add the #3526 checks (`docs/ux/evidence-check.md`, "Runtime assets") to the evidence.';

const checklist = (kind, runtime) => {
  const k = KINDS[kind];
  return `### Brief (${kind})
- **Goal:** the ticket title and its acceptance steps, above.
- **Real role:** the seeded role that does the job (\`--as <seed-role-email>\`).
- **Allowed scope:** the files the ticket names. Change no role permission.
- **Retained behaviour:** every feature on the screen today, listed before you start.
- **Tests:** write the failing test first (\`tdd\`), then make it pass.
- **Skills:** ${k.skills}
- **Evidence:** ${k.evidence}${runtime ? `\n  ${RUNTIME}` : ''}
- **Private handover:** notes and pictures go under \`docs/private/\`, never a tracked file.
${k.screen ? `\n${SCREEN}\n` : ''}`;
};

/** The brief text. Issues are plain objects, so the test needs no network. */
export const renderBrief = (issues, { kind, runtime } = {}) => [
  `# Task: ${issues.length} ticket${issues.length > 1 ? 's' : ''}\n\nRead each ticket in full with \`gh issue view <number>\` before you start.\n`,
  ...issues.map((i) => `## ${i.number}: ${i.title}\n${i.url}\nLabels: ${i.labels.map((l) => l.name).join(', ') || 'none'}\n\n${i.body}\n`),
  kind ? checklist(kind, runtime) : '',
  TAIL,
].join('\n');

/** Where the coordinator sends a worker's report: back, on hold, or to the next check. */
export const reportRoute = (text, { ui = false, shared = false } = {}) => {
  if (!/^Proof:\s*\S/m.test(text)) return { refuse: 'no Proof: line' };
  if (ui && !/^UX-Evidence:\s*\S/m.test(text)) return { refuse: 'a UI report needs a UX-Evidence: line' };
  if (/\b(removes?|drops?|deletes?)\b/i.test(text)) return { hold: 'keep the feature until the owner names the removal' };
  if (ui) return { next: shared ? 'coordinator verification of the shared design (check-ux-evidence, then the rendered result); no owner reply needed' : 'node scripts/check-ux-evidence.mjs, then scripts/accept-work.sh', waitForOwner: false };
  return { next: 'scripts/accept-work.sh <branch>' };
};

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

const gh = (args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
const flag = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv.splice(i, 2)[1]; };

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const route = flag('--route');
  if (route) {
    const r = reportRoute(readFileSync(route, 'utf8'), { ui: process.argv.includes('--ui'), shared: process.argv.includes('--shared') });
    console.log(JSON.stringify(r));
    process.exit(r.refuse ? 1 : 0);
  }
  const kind = flag('--kind');
  const runtime = process.argv.includes('--runtime');
  if (kind && !KINDS[kind]) { console.error(`brief: kind must be one of ${Object.keys(KINDS).join(', ')}`); process.exit(2); }
  const numbers = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
  if (!numbers.length) { console.error('usage: node scripts/brief.mjs [--kind <kind>] [--runtime] <issue> [<issue> ...]'); process.exit(2); }
  let issues;
  try {
    issues = numbers.map((n) => ({
      ...gh(['issue', 'view', n, '--json', 'number,title,state,labels,url,body,assignees']),
      blockers: gh(['api', `repos/{owner}/{repo}/issues/${n}/dependencies/blocked_by`]).filter((b) => b.state === 'open').map((b) => b.number),
    }));
  } catch (e) { console.error(`brief: a tracker query failed, nothing dispatched: ${e.message.split('\n')[0]}`); process.exit(1); }
  const refused = issues.map((i) => [i, refusal(i)]).filter(([, why]) => why);
  if (refused.length) { for (const [i, why] of refused) console.error(`brief: #${i.number} ${why}: ${i.title}`); process.exit(1); }
  console.log(renderBrief(issues, { kind, runtime }));
}
