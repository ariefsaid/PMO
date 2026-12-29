import { describe, expect, it } from 'vitest';
import { instantMicros } from './instantMicros';

describe('instantMicros', () => {
  const base = Date.UTC(2026, 2, 1, 3, 0, 0) * 1000;
  it.each([
    ['2026-03-01T03:00:00Z', 0],
    ['2026-03-01T03:00:00.5Z', 500_000],
    ['2026-03-01T03:00:00.000001Z', 1],
    ['2026-03-01T03:00:00.000999+00:00', 999],
    ['2026-03-01 10:00:00.000400+07:00', 400],
    ['2026-02-28T21:30:00.000400-05:30', 400],
    // PostgreSQL stores six places; a seventh and later is cut, not rounded.
    ['2026-03-01T03:00:00.000001999Z', 1],
  ])('reads %s to the microsecond', (value, micros) => {
    expect(instantMicros(value)).toBe(base + micros);
  });

  it('falls back to the millisecond reading for another format, and is not a number for text', () => {
    expect(instantMicros('2026-03-01')).toBe(Date.UTC(2026, 2, 1) * 1000);
    expect(instantMicros('soon')).toBeNaN();
  });
});
