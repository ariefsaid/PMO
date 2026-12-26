import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The two lines that declare the shape of a first read hold the word as a type, not a key.
const DECLARATIONS = [/^interface FirstRead\b/, /^const firstPage\b/];

describe('the early page reads (#3780)', () => {
  it('(N) write no key of their own: each read is a builder that the page hook also uses', () => {
    const source = readFileSync(new URL('./pageFirstReads.ts', import.meta.url), 'utf8');
    const inline = source.split('\n')
      .map((text, index) => ({ line: index + 1, text }))
      .filter(({ text }) => /\bqueryKey\s*:/.test(text) && !DECLARATIONS.some((declaration) => declaration.test(text)));
    expect(inline).toEqual([]);
  });
});
