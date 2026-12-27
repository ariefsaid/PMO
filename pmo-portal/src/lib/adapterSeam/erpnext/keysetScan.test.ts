import { describe, expect, it } from 'vitest';
import { formatKeysetCursor, scanByKeyset, type KeysetRow } from './keysetScan.ts';

/** An ERPNext list: rows ordered by (modified, name), the keyset filters ANDed, at most pageSize rows. */
function erp(rows: KeysetRow[], pageSize: number) {
  const reads: Array<Array<[string, string, string]>> = [];
  const read = async (extra: Array<[string, string, string]>): Promise<KeysetRow[]> => {
    reads.push(extra);
    const ok = (r: KeysetRow) => extra.every(([field, op, value]) => {
      const v = r[field as 'name' | 'modified'];
      return op === '=' ? v === value : op === '>' ? v > value : op === '>=' ? v >= value : op === '<=' ? v <= value : false;
    });
    return rows.filter(ok).sort((a, b) => (a.modified + a.name).localeCompare(b.modified + b.name)).slice(0, pageSize);
  };
  return { read, reads };
}
const row = (name: string, modified: string): KeysetRow => ({ name, modified });
const NOW_CURSOR = formatKeysetCursor('2026-03-10 10:00:00', 'SI-9');

describe('#3805 the ERPNext read goes back a fixed period before its last position', () => {
  // A document is saved at 09:58 but commits after the read went past 10:00: its `modified` is older than the cursor.
  const late = row('SI-LATE', '2026-03-10 09:58:00.000000');
  const rows = [row('SI-1', '2026-03-10 09:00:00.000000'), row('SI-9', '2026-03-10 10:00:00.000000'), late];

  it('without an overlap the late document is never read (the fault)', async () => {
    const { read } = erp(rows, 50);
    const r = await scanByKeyset({ since: NOW_CURSOR, pageSize: 50, maxPages: 5, read });
    expect(r.rows.map((x) => x.name)).not.toContain('SI-LATE');
  });

  it('with the overlap the late document is read at the next run', async () => {
    const { read } = erp(rows, 50);
    const r = await scanByKeyset({ since: NOW_CURSOR, pageSize: 50, maxPages: 5, read, overlapSeconds: 600 });
    expect(r.rows.map((x) => x.name)).toContain('SI-LATE');
  });

  it('a document older than the period is not read again', async () => {
    const { read } = erp([row('SI-OLD', '2026-03-10 09:40:00.000000'), ...rows], 50);
    const r = await scanByKeyset({ since: NOW_CURSOR, pageSize: 50, maxPages: 5, read, overlapSeconds: 600 });
    expect(r.rows.map((x) => x.name)).not.toContain('SI-OLD');
  });

  it('the cursor never moves back: with nothing new it stays null (the stored one is kept)', async () => {
    const { read } = erp(rows, 50);
    const r = await scanByKeyset({ since: NOW_CURSOR, pageSize: 50, maxPages: 5, read, overlapSeconds: 600 });
    expect(r.cursor).toBeNull();
    expect(r.caughtUp).toBe(true);
  });

  it('new rows after the cursor still move it forward, and the overlap rows are not the cursor', async () => {
    const { read } = erp([...rows, row('SI-NEW', '2026-03-10 10:05:00.000000')], 50);
    const r = await scanByKeyset({ since: NOW_CURSOR, pageSize: 50, maxPages: 5, read, overlapSeconds: 600 });
    expect(r.cursor).toBe(formatKeysetCursor('2026-03-10 10:05:00.000000', 'SI-NEW'));
  });

  it('the extra reads are bounded: a busy window costs at most two requests per overlap page', async () => {
    const busy = Array.from({ length: 5000 }, (_, i) => row(`SI-${String(i).padStart(5, '0')}`, `2026-03-10 09:55:00.${String(i).padStart(6, '0')}`));
    const without = erp(busy, 100);
    await scanByKeyset({ since: NOW_CURSOR, pageSize: 100, maxPages: 5, read: without.read });
    const withOverlap = erp(busy, 100);
    await scanByKeyset({ since: NOW_CURSOR, pageSize: 100, maxPages: 5, read: withOverlap.read, overlapSeconds: 600, overlapMaxPages: 2 });
    expect(withOverlap.reads.length - without.reads.length).toBeLessThanOrEqual(2 * 2);
  });

  it('a fresh organisation (no cursor) reads no overlap', async () => {
    const { read, reads } = erp(rows, 50);
    await scanByKeyset({ since: null, pageSize: 50, maxPages: 5, read, overlapSeconds: 600 });
    expect(reads.every((extra) => extra.every(([, op]) => op !== '<='))).toBe(true);
  });
});
