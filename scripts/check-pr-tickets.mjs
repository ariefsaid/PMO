#!/usr/bin/env node
// A pull request to dev says which tickets it finishes, or that it finishes none (#2963).
// Usage: node scripts/check-pr-tickets.mjs <pull request number>
// It reads the text from GitHub, not from the CI event, so a corrected text passes on a re-run.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const callGh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// GitHub's closing words, only where a line, sentence or clause starts. "does not close #3" names nothing.
const START = String.raw`(?:^|[.;:,|()]|\band\b)[\s*_+-]*`;
const WORD = String.raw`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)[*_]*:?[*_]*\s+`;
const TICKETS = new RegExp(String.raw`${START}${WORD}(#\d+\b(?:\s*(?:,\s*and|,|&|and)\s*#\d+\b)*)`, 'gim');
const NONE = new RegExp(String.raw`${START}${WORD}(?:none|no (?:ticket|issue)s?)\b`, 'im');

export function parseTickets(body) {
  const text = (body ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, '');
  const numbers = [...text.matchAll(TICKETS)].flatMap((match) => match[1].match(/\d+/g).map(Number));
  return { tickets: [...new Set(numbers)], none: NONE.test(text) };
}

export function checkPullRequest(number, gh = callGh) {
  const pull = JSON.parse(gh(['api', `repos/{owner}/{repo}/pulls/${number}`]));
  if (pull.base.ref !== 'dev') return { ok: true, message: `#${number} does not go to dev: not checked` };
  if (pull.user?.type === 'Bot') return { ok: true, message: `#${number} was opened by a bot: not checked` };
  const { tickets, none } = parseTickets(pull.body);
  if (tickets.length && none) return { ok: false, message: `#${number} says both that it closes tickets and that it closes none. Keep one.` };
  if (tickets.length) return { ok: true, message: `#${number} finishes ${tickets.map((n) => `#${n}`).join(', ')}` };
  if (none) return { ok: true, message: `#${number} finishes no ticket` };
  return {
    ok: false,
    message: `#${number} does not say which tickets it finishes. Start a line of its text with "Closes #123, closes #124" or "Closes none". Then run this job again.`,
  };
}

function main([number]) {
  if (!/^[1-9]\d*$/.test(number ?? '')) {
    console.error('usage: check-pr-tickets.mjs <pull request number>');
    return 2;
  }
  const { ok, message } = checkPullRequest(number);
  (ok ? console.log : console.error)(message);
  return ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main(process.argv.slice(2)));
