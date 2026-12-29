import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { AppError } from '@/src/lib/appError';
import { useSaveErrorLine } from './useSaveErrorLine';

const line = (err: unknown, opts?: { read?: boolean }) => renderHook(() => useSaveErrorLine()).result.current(err, opts);

describe('useSaveErrorLine', () => {
  it('replaces an unknown failure with what to do next', () => {
    const text = line(new AppError('duplicate json key at $.x', 'PGRST102'));
    expect(text).toMatch(/did not go through\. Try again/);
    expect(text).not.toMatch(/json key|PGRST/);
  });

  it('replaces a non-error value', () => {
    expect(line({ message: 'relation "x" does not exist' })).toMatch(/Try again/);
  });

  it('keeps the reason of a known refusal', () => {
    expect(line(new AppError('an ERPNext Budget command is unsettled; retry the archive after it has completed', 'P0001')))
      .toMatch(/An ERPNext Budget command is unsettled; retry the archive/);
    expect(line(new AppError('separation of duties: You edited this version, so someone else must activate it.', '42501')))
      .toMatch(/someone else must activate it/);
    expect(line(new AppError('timesheet hours are in time-and-materials claim TM-4', '55000'))).toMatch(/claim TM-4/);
  });

  it('gives a bare refusal its next step', () => {
    const text = line(new AppError('not authorized to archive this budget version', '42501'));
    expect(text).toMatch(/Ask an administrator/);
    expect(text).not.toMatch(/not authorized/);
  });

  it('says a lost reply may have been saved, and how to find out', () => {
    expect(line(new TypeError('Failed to fetch'))).toMatch(/may or may not have been saved\. Check/);
  });

  it('says nothing about saving when a read fails', () => {
    for (const err of [new TypeError('Failed to fetch'), new AppError('bad row')]) {
      const text = line(err, { read: true });
      expect(text).toMatch(/could not be loaded\. Check your connection/);
      expect(text).not.toMatch(/saved|bad row|fetch/);
    }
  });
});
