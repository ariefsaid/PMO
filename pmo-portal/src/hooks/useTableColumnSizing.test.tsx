import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  columnDefaultSize,
  columnMaxSize,
  columnMinSize,
  readColumnSizing,
  useTableColumnSizing,
  type ColumnSizeConfig,
} from './useTableColumnSizing';

const SAVE = 'pmo.table.t.widths.v1:u';
const columns: ColumnSizeConfig[] = [
  { key: 'name', kind: 'primary' },
  { key: 'status', kind: 'status' },
  { key: 'qty', minSize: 60, maxSize: 200, size: 90 },
];

beforeEach(() => localStorage.clear());

describe('column sizes', () => {
  it('holds the primary and status columns to their contract, and lets another column set its own limits', () => {
    expect(columnMinSize({ key: 'name', kind: 'primary', minSize: 100 })).toBe(240);
    expect(columnMinSize({ key: 'status', kind: 'status', minSize: 200 })).toBe(200);
    expect(columnMinSize({ key: 'x' })).toBeUndefined();
    expect(columnMaxSize({ key: 'name', kind: 'primary' })).toBe(640);
    expect(columnMaxSize({ key: 'status', kind: 'status', maxSize: 100 })).toBe(112);
    expect(columnDefaultSize({ key: 'name', kind: 'primary' })).toBe(320);
    expect(columnDefaultSize({ key: 'status', kind: 'status' })).toBe(140);
    expect(columnDefaultSize(columns[2])).toBe(90);
  });

  it('reads saved widths clamped to each column, and drops what is not a saved width of a known column', () => {
    localStorage.setItem(SAVE, JSON.stringify({ name: 9999, status: 10, qty: 100, gone: 50, bad: 'x' }));
    expect(readColumnSizing('t', 'u', columns)).toEqual({ name: 640, status: 112, qty: 100 });
  });

  it('keeps a width a person set under the declared minimum, because the table lets them set it', () => {
    localStorage.setItem(SAVE, JSON.stringify({ status: 90 }));
    expect(readColumnSizing('t', 'u', columns)).toEqual({ status: 90 });
  });

  it('reads nothing without a table, a user or a readable save', () => {
    localStorage.setItem(SAVE, '{not json');
    expect(readColumnSizing('t', 'u', columns)).toEqual({});
    localStorage.removeItem(SAVE);
    expect(readColumnSizing(undefined, 'u', columns)).toEqual({});
    expect(readColumnSizing('t', undefined, columns)).toEqual({});
  });

  it('moves a live resize through state and saves once, when the gesture ends (#2102)', () => {
    localStorage.setItem(SAVE, JSON.stringify({ name: 400 }));
    const { result } = renderHook(() => useTableColumnSizing('t', 'u', columns));
    expect(result.current.columnSizing).toEqual({ name: 400 });
    act(() => result.current.onColumnSizingChange({ name: 500 }));
    expect(result.current.columnSizing).toEqual({ name: 500 });
    expect(localStorage.getItem(SAVE)).toBe('{"name":400}');
    act(() => result.current.persistColumnSizing());
    expect(localStorage.getItem(SAVE)).toBe('{"name":500}');
  });

  it('reads the save again when the user changes', () => {
    localStorage.setItem('pmo.table.t.widths.v1:v', JSON.stringify({ name: 300 }));
    const { result, rerender } = renderHook(({ user }: { user: string }) => useTableColumnSizing('t', user, columns), {
      initialProps: { user: 'u' },
    });
    expect(result.current.columnSizing).toEqual({});
    rerender({ user: 'v' });
    expect(result.current.columnSizing).toEqual({ name: 300 });
  });
});
