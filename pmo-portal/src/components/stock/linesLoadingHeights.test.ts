import { describe, expect, it } from 'vitest';
import { MOVEMENT_LINES_RESERVE, writeOffLinesReserve } from './linesLoadingHeights';

describe('line editor loading reserve (#2197)', () => {
  it('a new count reserves its measured sheet body (the grid row is 61px, so 143px with the head and the add action)', () => {
    expect(writeOffLinesReserve({ kind: 'count', hasWarehouse: false })).toEqual({ phone: 276, md: 143 });
    expect(writeOffLinesReserve({ kind: 'count', hasWarehouse: true })).toEqual({ phone: 246, md: 143 });
  });
  it('a new adjustment is the same with or without a warehouse', () => {
    expect(writeOffLinesReserve({ kind: 'adjustment', hasWarehouse: false })).toEqual(writeOffLinesReserve({ kind: 'adjustment', hasWarehouse: true }));
  });
  it('a reopened draft sizes to its lines, and an adjustment adds a cost field per in-direction line', () => {
    expect(writeOffLinesReserve({ kind: 'count', hasWarehouse: true, draftLines: 2 })).toEqual({ phone: 448, md: 240 });
    expect(writeOffLinesReserve({ kind: 'adjustment', hasWarehouse: true, draftLines: 2, inDirectionLines: 0 })).toEqual({ phone: 608, md: 240 });
    expect(writeOffLinesReserve({ kind: 'adjustment', hasWarehouse: true, draftLines: 1, inDirectionLines: 1 })).toEqual({ phone: 430, md: 161 });
  });
  it('every movement kind has a reserve', () => {
    for (const k of ['receive', 'issue', 'return', 'transfer']) expect(MOVEMENT_LINES_RESERVE[k].md).toBeGreaterThan(0);
  });
});
