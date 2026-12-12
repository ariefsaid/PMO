import { describe, expect, it } from 'vitest';
import { isMostUrgentLateRow } from './lateTextRows';

describe('isMostUrgentLateRow', () => {
  const rows = [{ id: 'a' }, { id: 'b' }];

  it('is true only for the first row, where a most-urgent-first list sorts it', () => {
    expect(isMostUrgentLateRow(rows, rows[0])).toBe(true);
    expect(isMostUrgentLateRow(rows, rows[1])).toBe(false);
  });

  it('is false for every row of an empty list and for a row the list does not hold', () => {
    expect(isMostUrgentLateRow([], rows[0])).toBe(false);
    expect(isMostUrgentLateRow(rows, { id: 'c' })).toBe(false);
  });
});
