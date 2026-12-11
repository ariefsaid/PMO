import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('joins the classes that are set and drops the ones that are not', () => {
    expect(cn('a', false, undefined, null, '', 'b')).toBe('a b');
    expect(cn()).toBe('');
  });

  it('keeps both classes of a conflict, so the style sheet order decides', () => {
    // The library `cn` (src/components/shadcn/cn) merges a conflict and keeps the last class. This
    // one does not: the hand-built parts were written against it.
    expect(cn('p-2', 'p-4')).toBe('p-2 p-4');
  });
});
