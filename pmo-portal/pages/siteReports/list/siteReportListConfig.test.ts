import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { DsrReportListRow } from '@/src/lib/db/dailySiteReports';
import { siteReportColumns } from './siteReportListConfig';

// A translator that answers with the plain-English default the code passes, as the app does for a missing key.
const t = ((_key: string, d?: unknown) => (typeof d === 'string' ? d : (d as { defaultValue?: string } | undefined)?.defaultValue ?? _key)) as unknown as TFunction;

describe('L3 the list export writes the status in words', () => {
  it.each([['waiting_check', 'Waiting for check'], ['submitted', 'Waiting to validate'], ['draft', 'Draft'], ['returned', 'Returned'], ['validated', 'Validated']])('%s is written as %s', (status, words) => {
    const column = siteReportColumns(t, undefined).find((c) => c.key === 'status')!;
    expect(column.exportValue?.({ status } as DsrReportListRow)).toBe(words);
  });
});
