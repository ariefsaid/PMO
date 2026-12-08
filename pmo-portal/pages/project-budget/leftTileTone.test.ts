import { describe, expect, it } from 'vitest';
import { leftTileTone } from './leftTileTone';

describe('the Budget tab "Left" tile colour', () => {
  it('is red over budget, amber under a tenth left, green otherwise or when the share is unknown', () => {
    expect(leftTileTone(true, 0)).toBe('red');
    expect(leftTileTone(false, 9.9)).toBe('amber');
    expect(leftTileTone(false, 10)).toBe('green');
    expect(leftTileTone(false, null)).toBe('green');
  });
});
