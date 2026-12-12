import { describe, expect, it } from 'vitest';
import { procurementTone } from './procurementTone';

describe('procurementTone', () => {
  it('distinguishes draft, requested and approved purchases', () => {
    expect(procurementTone('Draft')).toBe('neutral');
    expect(procurementTone('Requested')).toBe('warning');
    expect(procurementTone('Approved')).toBe('positive');
  });
});
