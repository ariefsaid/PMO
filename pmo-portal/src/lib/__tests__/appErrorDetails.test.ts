import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toAppError } from '@/src/lib/appError';

/** #2984: a helper that rebuilds the error from `message` and `code` drops the DETAIL the refusal module reads. */
const ROOTS = ['src', 'pages', 'components'];
// The edge-function adapters run under Deno with explicit `.ts` imports; they keep their own conversion.
const SKIP = ['src/lib/adapterSeam/', 'src/lib/appError.ts', 'src/lib/pagedRead.ts'];

// Attachment module, converted in a later slice (#2984).
const PENDING = ['src/lib/db/documents.ts'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'node_modules' || name === '__tests__' ? [] : sources(p);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

describe('error helpers keep the database detail', () => {
  it('toAppError carries message, code and details', () => {
    const e = toAppError({ message: 'PCI_CREW: x', code: 'P0001', details: '{"n":"2"}' });
    expect([e.message, e.code, e.details]).toEqual(['PCI_CREW: x', 'P0001', '{"n":"2"}']);
  });

  it('no data helper builds an AppError from message and code alone', () => {
    const offenders = ROOTS.flatMap(sources)
      .filter((p) => !SKIP.some((s) => p.startsWith(s)) && !PENDING.includes(p))
      .filter((p) => /new AppError\(([\w.]+)\.message, \1\.code[,)]/.test(readFileSync(p, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
