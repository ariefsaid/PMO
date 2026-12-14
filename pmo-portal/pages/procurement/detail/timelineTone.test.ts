import { describe, expect, it } from 'vitest';
import { timelineTone } from './timelineTone';

describe('procurement timeline status tones', () => {
  it('maps approved, submitted, notes and closed records to their status colours', () => {
    expect(timelineTone('Approved')).toBe('success');
    expect(timelineTone('Submitted')).toBe('warning');
    expect(timelineTone('Requested')).toBe('warning');
    expect(timelineTone('note')).toBe('info');
    expect(timelineTone('Closed')).toBe('neutral');
  });
});
