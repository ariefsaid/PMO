import { describe, expect, it } from 'vitest';
import { hideColumnsThatDoNotFit } from '../hideColumnsThatDoNotFit';

// The All view's columns and their minimum widths as ProcurementBlock builds them.
const allView = [
  { key: 'title', minSize: 180 }, { key: 'project', minSize: 150 }, { key: 'owner', minSize: 124 },
  { key: 'value', minSize: 92 }, { key: 'stage', minSize: 120 }, { key: 'next-step', minSize: 150 },
  { key: 'age', minSize: 80, exportOnly: true },
];

describe('hideColumnsThatDoNotFit', () => {
  it('keeps Raised by and Project at the 1440 list width (about 1108)', () => {
    const hidden = hideColumnsThatDoNotFit(allView, new Set(), 1108);
    expect(hidden.has('owner')).toBe(false);
    expect(hidden.has('project')).toBe(false);
  });
  it('hides Raised by first, then Project, when the list is narrow', () => {
    expect([...hideColumnsThatDoNotFit(allView, new Set(), 1000)]).toEqual(['owner']);
    expect([...hideColumnsThatDoNotFit(allView, new Set(), 800)]).toEqual(['owner', 'project']);
  });
});
