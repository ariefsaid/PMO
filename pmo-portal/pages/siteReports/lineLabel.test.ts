import { describe, expect, it } from 'vitest';
import type { DsrLineChange } from '@/src/lib/db/dailySiteReports';
import { lineLabel } from './lineLabel';

const line = { id: 'a', workOrderLineId: 'l1', subStage: '', quantity: '34' };
const change = (over: Partial<DsrLineChange>): DsrLineChange => ({ id: 'c', line_id: 'a', field: 'quantity', party: 'checker', round: 1, old_value: 36, new_value: 34, changed_by: 'u', changed_at: '2026-03-10T09:00:00Z', ...over });

describe('the label of a changed line follows the viewer', () => {
  it('the checker at work reads short words in grey', () => {
    expect(lineLabel([change({})], line, false, 'checker')).toMatchObject({ key: 'mode.checker.changed', fallback: 'Changed', tone: 'grey' });
    expect(lineLabel([change({ field: 'removed' })], line, false, 'checker')).toMatchObject({ fallback: 'Removed', tone: 'grey' });
    expect(lineLabel([change({ field: 'added' })], line, false, 'checker')).toMatchObject({ fallback: 'Added', tone: 'grey' });
  });
  it('the validator reads short words in blue', () => {
    expect(lineLabel([change({})], line, false)).toMatchObject({ fallback: 'Quantity changed', tone: 'blue' });
    expect(lineLabel([change({ field: 'item' })], line, false)).toMatchObject({ fallback: 'Item chosen', tone: 'blue' });
  });
  it('the author reads who changed it: the checker in blue, the author in grey', () => {
    expect(lineLabel([change({})], line, true)).toMatchObject({ key: 'changedByChecker', tone: 'blue' });
    expect(lineLabel([change({ party: 'author' })], line, true)).toMatchObject({ key: 'changedByAuthor', tone: 'grey' });
    expect(lineLabel([change({ party: 'author', field: 'removed' })], line, true)).toMatchObject({ key: 'removedByYou', tone: 'grey' });
  });
});
