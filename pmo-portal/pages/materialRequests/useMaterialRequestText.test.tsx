import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { BahasaProvider } from '@/test/bahasa';
import { AppError } from '@/src/lib/appError';
import { useRefusalText } from './useMaterialRequestText';

const inBahasa = ({ children }: { children: ReactNode }) => <BahasaProvider namespaces={['materialRequests']}>{children}</BahasaProvider>;
const cutoff = (details?: string) => new AppError('MRQ_CUTOFF: reworded, 09:00 and 2020-01-01', 'P0001', details);
const DETAILS = '{"time":"12:00","date":"2026-11-22"}';

describe('#2745 the cut-off refusal', () => {
  it('says the time and the date of the details, whatever the sentence says', () => {
    expect(renderHook(() => useRefusalText()).result.current(cutoff(DETAILS)))
      .toMatch(/^Requests for tomorrow closed at 12:00\. The earliest date you can request is 22 Nov( 2026)?\.$/);
  });
  it('reads in Indonesian', () => {
    expect(renderHook(() => useRefusalText(), { wrapper: inBahasa }).result.current(cutoff(DETAILS)))
      .toMatch(/^Permintaan untuk besok ditutup pukul 12:00\. Tanggal paling awal yang bisa diminta adalah 22 Nov/);
  });
  it('names no figure when the details carry none', () => {
    expect(renderHook(() => useRefusalText()).result.current(cutoff()))
      .toBe('The daily cut-off has passed for tomorrow. Choose a later needed-by date.');
  });
});
