// @vitest-environment node
/**
 * Guard (#3784): switching off the hook dependency rule needs a reason on the same line,
 * written after `--`. A wrong switch-off shows old data or runs an effect too often, and
 * the next reader cannot tell it was meant. `src/components/reui` is copied library code and stays exempt.
 */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '../../..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'playwright-report', 'test-results', '.git']);
const EXEMPT = join('src', 'components', 'reui') + '/';
const SELF = 'src/lib/lint/hookDepsReasons.test.ts';

const DISABLE = /eslint-disable(?:-next-line|-line)?\b[^\n]*react-hooks\/exhaustive-deps/;
/** `-- reason` with at least one word after the dashes. */
const REASON = /react-hooks\/exhaustive-deps[^\n]*?\s--\s+\S/;

/** Returns the 1-based line numbers that switch the rule off without a reason. */
export function linesWithoutReason(source: string): number[] {
  const bad: number[] = [];
  source.split('\n').forEach((line, i) => {
    if (DISABLE.test(line) && !REASON.test(line)) bad.push(i + 1);
  });
  return bad;
}

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(join(dir, entry.name));
    } else if (/\.(ts|tsx)$/.test(entry.name)) yield join(dir, entry.name);
  }
}

describe('hook dependency switch-offs carry a reason', () => {
  const off = 'eslint-' + 'disable';
  const rule = 'react-hooks/' + 'exhaustive-deps';

  it('flags a switch-off with no reason', () => {
    expect(linesWithoutReason(`// ${off}-next-line ${rule}`)).toEqual([1]);
    expect(linesWithoutReason(`x(); // ${off}-line ${rule} --`)).toEqual([1]);
    expect(linesWithoutReason(`ok\n/* ${off} ${rule} */`)).toEqual([2]);
  });

  it('accepts a switch-off with a reason on the same line', () => {
    expect(linesWithoutReason(`// ${off}-next-line ${rule} -- runs once on mount`)).toEqual([]);
    expect(linesWithoutReason(`x(); // ${off}-line ${rule} -- ids joined`)).toEqual([]);
  });

  it('ignores other rules', () => {
    expect(linesWithoutReason(`// ${off}-next-line no-console`)).toEqual([]);
  });

  it('finds none in our own code', () => {
    const found: string[] = [];
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file);
      if (rel.startsWith(EXEMPT) || rel === SELF) continue;
      for (const n of linesWithoutReason(readFileSync(file, 'utf8'))) found.push(`${rel}:${n}`);
    }
    expect(found, 'add `-- reason` after the rule name, or fix the dependencies').toEqual([]);
  });
});
