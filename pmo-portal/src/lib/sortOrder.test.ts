import { describe, expect, it } from 'vitest';
import { compareInstants, compareText, newestFirst } from './sortOrder';

const sorted = (rows: { id: string; created_at: string }[]) => [...rows].sort(newestFirst).map((row) => row.id);

describe('sortOrder (#2989)', () => {
  it('compares text by value, not by the locale', () => {
    expect(['b', 'a', 'B', 'a'].sort(compareText)).toEqual(['B', 'a', 'a', 'b']);
    expect(compareText('x', 'x')).toBe(0);
  });
  it('compares instants across offsets and to the microsecond', () => {
    expect(compareInstants('2026-03-01T09:00:00+07:00', '2026-03-01T02:30:00Z')).toBeLessThan(0);
    expect(compareInstants('2026-03-01T03:00:00.000999Z', '2026-03-01T03:00:00.000001Z')).toBeGreaterThan(0);
    expect(compareInstants('2026-03-01T10:00:00.0004+07:00', '2026-03-01T03:00:00.000400Z')).toBe(0);
  });
  it('puts the newest instant first and settles a tie by id ascending', () => {
    expect(sorted([
      { id: 'c', created_at: '2026-05-01T01:00:00Z' },
      { id: 'a', created_at: '2026-04-30T23:00:00Z' },
      { id: 'b', created_at: '2026-05-01T08:00:00+07:00' },
      { id: 'd', created_at: '2026-05-01T01:00:00.000001Z' },
    ])).toEqual(['d', 'b', 'c', 'a']);
  });
});
