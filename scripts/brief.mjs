#!/usr/bin/env node
/**
 * Writes a worker's brief from the tracker, so every fact in it comes from a query and every brief
 * ends with the same limits and the same way to hand work back (7 Dec 2026: a hand-written brief
 * said "about twenty tickets" where the tracker had 144).
 *
 *   node scripts/brief.mjs [--kind field|redesign|analytics|nonvisual] [--runtime] [--live 12,13] <issue> ...
 *   node scripts/brief.mjs --route <report-file> [--ui] [--shared]   → where the coordinator sends a report
 *   node scripts/brief.mjs --verify                                  → the coordinator's pre-merge checks
 * The brief starts with the docs/burst.md worker brief and prints each full ticket body once. It refuses
 * a ticket that is closed, a decision, assigned, blocked (every blocker page), or has a live worker
 * (--live), and prints nothing when any query fails. Workers never push or run browser, database,
 * type-check or box runs: those are the coordinator's (--verify).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Why this issue cannot go to a worker, or '' when it can. */
export const refusal = (issue, { live = [] } = {}) =>
  issue.state !== 'OPEN' ? 'is closed'
  : issue.labels.some((l) => l.name === 'delivery:decision') ? 'is a decision for the owner'
  : live.includes(issue.number) ? 'has a live worker'
  : issue.assignees?.length ? `is claimed by ${issue.assignees.map((a) => a.login).join(', ')}`
  : issue.blockers?.length ? `has open blockers ${issue.blockers.map((n) => `#${n}`).join(', ')}`
  : '';

const SCREEN = `Minimal code on a screen means compose a vendored or shared component (\`docs/ui-catalog.md\`). A hand-written control, table or layout is the over-build.
Test shared behaviour once and scan every use for binding, allowed data, role and stored value. The coordinator reuses one browser journey per role job and one comparison per screen type against live ReUI. Inspect individual exceptions only.
Use the PMO BMad workflow in docs/ux/screen-workflow.md. Read docs/ux/lessons.md before work. Each specialist uses a fresh chat.
Sally (bmad-agent-ux-designer) audits the job and prepares the target picture and capability inventory. Start bmad-agent-dev only with the owner-approved picture and its decision reference. Report a missing target instead of deciding placement.
Return the rendered result for independent comparison by bmad-review. The coordinator arranges browser evidence. A removal needs the owner's words naming the feature. Keep the feature until then.`;

/** What each kind of brief adds. Every kind states the same eight headings. */
export const KINDS = {
  field: { skills: '`tdd`; `docs/ux/screen-rules.md` for the field meaning.', evidence: 'Test the shared field and its stored identity once. Supply the binding scan or focused exception evidence with `UX-Evidence: <path>` (kind `visual`).', screen: true },
  redesign: { skills: '`bmad-agent-dev` with the approved target and library parts.', evidence: 'A live ReUI reference (a https://reui.io/ link), the retained functions, the five Impeccable dimensions (accessibility, performance, theming, responsive, integrity) and `UX-Evidence: <path>` (kind `redesign`). The coordinator captures the representative before, after and phone states once.', screen: true },
  analytics: { skills: '`tdd`.', evidence: 'A test that each event fires exactly once per action and carries no personal data or token. No screen review.', screen: false },
  nonvisual: { skills: '`tdd`.', evidence: 'The unit test and the `Proof:` command. No screen review.', screen: false },
};

const RUNTIME = 'Check bundle and read limits under #3526 and #3534. Reuse one 100-user campaign on the release candidate.';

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

const BURST = fileURLToPath(new URL('../docs/burst.md', import.meta.url));

/** The docs/burst.md "Worker brief" block, with its Task line naming the tickets. */
export const workerBrief = (issues) => readFileSync(BURST, 'utf8').split('## Worker brief')[1].split('```')[1].trim().split('\n')
  .map((l) => (l.startsWith('Task:') ? `Task: ${issues.map((i) => `#${i.number}`).join(', ')}, with the Proof command from the hand-back below. Migration number, if needed: none.` : l))
  .join('\n') + '\n';

/** The brief text. Issues are plain objects, so the test needs no network. */
export const renderBrief = (issues, { kind, runtime } = {}) => [
  workerBrief(issues),
  `# Task: ${issues.length} ticket${issues.length > 1 ? 's' : ''}\n\nRead each ticket in full with \`gh issue view <number>\` before you start.\n`,
  ...issues.map((i) => `## ${i.number}: ${i.title}\n${i.url}\nLabels: ${i.labels.map((l) => l.name).join(', ') || 'none'}\n\n${i.body}\n`),
  kind ? checklist(kind, runtime) : '',
  TAIL,
].join('\n');

const REMOVAL = /\b(removes?|removed|removing|removal|drops?|dropped|dropping|deletes?|deleted|deleting)\b/i;
const NEGATED = /\b(no|not|none|nothing|never|without)\b/i;

/** Where the coordinator sends a worker's report: back, on hold, or to the next check. */
export const reportRoute = (text, { ui = false, shared = false } = {}) => {
  const has = (key) => new RegExp(`^${key}:[ \\t]*[^\\s<]`, 'm').test(text);
  if (!has('Proof')) return { refuse: 'no Proof: line with a command' };
  if ((ui || shared) && !has('UX-Evidence')) return { refuse: 'a UI report needs a UX-Evidence: line with a path' };
  // #3333: a screen built without its design skills goes back; it is never a listed deviation.
  const skipped = text.match(/^[ \t*_-]*skills?[ \t]+(?:were[ \t]+)?not[ \t]+run[ \t*_:]*(.*)$/im)?.[1].trim();
  if ((ui || shared) && skipped && !/^(none|no|nothing)\b/i.test(skipped)) return { refuse: 'a required skill was not run' };
  if (text.split('\n').some((l) => REMOVAL.test(l) && !NEGATED.test(l))) return { hold: 'keep the feature until the owner names the removal' };
  if (ui || shared) {
    const scope = shared ? 'shared design and its exceptions' : 'screen';
    return { next: `Verify prior owner approval of the target. Run node scripts/check-ux-evidence.mjs <evidence.json>. In a fresh chat use bmad-review to compare the rendered ${scope} with the approved picture before scripts/accept-work.sh.`, waitForOwner: false };
  }
  return { next: 'scripts/accept-work.sh <branch>' };
};

/** The coordinator's checks before a branch joins the batch. Workers never run these. */
export const VERIFY = `# Pre-merge verification (coordinator only)
1. Before screen work, confirm the owner-approved picture, decision reference and original capability list. After the build, arrange an independent bmad-review against the rendered result.
2. For screens, run \`npx vitest run src/components/ui/__tests__\` and identify affected journeys with \`node scripts/affected-e2e.mjs --base origin/dev\`. Use the test box for browser runs. Prove new journeys before dev with \`scripts/test-box.sh box/<topic> e2e <spec>\`.
3. After review, \`scripts/accept-work.sh <branch>\` checks proof before merging. Run \`scripts/prove.sh\` before pushing. Follow docs/ci-push-rules.md for integrated and affected proof after merge.
4. The type check, database tests and every push stay with the coordinator.
`;

const TAIL = `

## Limits
- Work in your own worktree off \`origin/dev\`. Commit locally. Push nothing and open no pull request.
- Run only your own unit test file, through \`scripts/with-test-lock.sh\`, and \`npm run check:guards\` in \`pmo-portal/\`. Leave the type check, browser tests, database tests and every shared test run to the coordinator.
- Do not close, comment on or relabel an issue. Name each such action in your report; the coordinating session does it after it checks your work.
- A ticket that needs a migration, a permission change or a money rule stops there: report what you found.

## Hand back
- Your last commit message for each ticket carries one line: \`Proof: <a local command, such as your unit test file, that exits 0 only when this work holds>\`. The coordinator runs it again before your branch joins the batch and refuses a branch without one.
- Report one table: ticket, cause, what changed, the Proof command, and any action you propose on the tracker.
`;

const ghJson = (args) => JSON.parse(execFileSync('gh', args, { encoding: 'utf8' }));
const flag = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv.splice(i, 2)[1]; };

/** The whole brief, or a thrown error. Nothing is returned when any query fails or any ticket is refused. */
export const build = (numbers, { kind, runtime, live = [] } = {}, gh = ghJson) => {
  let issues;
  try {
    issues = numbers.map((n) => ({
      ...gh(['issue', 'view', n, '--json', 'number,title,state,labels,url,body,assignees']),
      blockers: gh(['api', '--paginate', '--slurp', `repos/{owner}/{repo}/issues/${n}/dependencies/blocked_by`])
        .flat().filter((b) => b.state === 'open').map((b) => b.number),
    }));
  } catch (e) { throw new Error(`a tracker query failed, nothing dispatched: ${e.message.split('\n')[0]}`, { cause: e }); }
  const refused = issues.map((i) => [i, refusal(i, { live })]).filter(([, why]) => why);
  if (refused.length) throw new Error(refused.map(([i, why]) => `#${i.number} ${why}: ${i.title}`).join('\n'));
  return renderBrief(issues, { kind, runtime });
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--verify')) { console.log(VERIFY); process.exit(0); }
  const route = flag('--route');
  if (route) {
    const r = reportRoute(readFileSync(route, 'utf8'), { ui: process.argv.includes('--ui'), shared: process.argv.includes('--shared') });
    console.log(JSON.stringify(r));
    process.exit(r.refuse ? 1 : r.hold ? 3 : 0);
  }
  const kind = flag('--kind');
  const live = (flag('--live') ?? '').split(',').filter(Boolean).map(Number);
  const runtime = process.argv.includes('--runtime');
  if (kind && !KINDS[kind]) { console.error(`brief: kind must be one of ${Object.keys(KINDS).join(', ')}`); process.exit(2); }
  const numbers = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
  if (!numbers.length) { console.error('usage: node scripts/brief.mjs [--kind <kind>] [--runtime] [--live 1,2] <issue> [<issue> ...]'); process.exit(2); }
  try { console.log(build(numbers, { kind, runtime, live })); } catch (e) { console.error(`brief: ${e.message}`); process.exit(1); }
}
