import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { AppError } from '@/src/lib/appError';
import { useCertificateErrorText } from './useCertificateErrorText';

const say = (err: unknown) => renderHook(() => useCertificateErrorText()).result.current(err);

describe('useCertificateErrorText', () => {
  it('#2745 the cap refusal reads from the catalogue with the figures of its details', () => {
    const details = JSON.stringify({ item: 'A', verified: '0', ordered: '1100', billed: '0', certified: '40.5' });
    expect(say(new AppError('SPC_OVER_CAP: reworded', 'SC001', details)))
      .toBe('Item A cannot be approved: verified 0, purchase order 1,100, billed 0, this certificate 40.5.');
  });
  it('#2745 a cap that cannot be read and lines that do not add up each say what to do', () => {
    expect(say(new AppError('SPC_CAP_UNREADABLE: reworded', 'SC001'))).toMatch(/could not be checked/);
    expect(say(new AppError('SPC_LINES_MISMATCH: reworded', 'SC001'))).toMatch(/do not add up/);
  });
  it('a refusal named by its detail keeps its sentence', () => {
    expect(say(new AppError('x', '42501', 'needs-different-approver'))).toBe('A certificate needs a different approver than the person who prepared and submitted it.');
  });
});
