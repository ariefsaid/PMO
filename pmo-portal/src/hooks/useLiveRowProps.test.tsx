import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { rowContentKey, useLiveRowProps } from './useLiveRowProps';

interface Row { id: string }
const row: Row = { id: 'r1' };

describe('useLiveRowProps', () => {
  it('gives rows callbacks of one identity that still call the latest props', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(
      (onActivate: (row: Row) => void) =>
        useLiveRowProps<Row, string>({ onActivate, accessibleRowLabel: () => 'Row', selectionLabel: () => 'Select' }),
      { initialProps: first },
    );
    const stable = result.current;
    rerender(second);
    expect(result.current).toBe(stable);
    act(() => stable.onActivate?.(row));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(row);
  });

  it('copies each menu item and routes the click of the copy to the menu of the latest render', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(
      ({ onClick }: { onClick: () => void }) =>
        useLiveRowProps<Row, string>({
          rowMenu: () => [{ label: 'Open', onClick }, { label: 'Delete', onClick, danger: true, disabled: true }],
          accessibleRowLabel: () => undefined,
          selectionLabel: () => '',
        }),
      { initialProps: { onClick: first } },
    );
    const [open, remove] = result.current.rowMenu(row) ?? [];
    expect(open).toMatchObject({ label: 'Open' });
    expect(remove).toMatchObject({ label: 'Delete', danger: true, disabled: true });
    rerender({ onClick: second });
    act(() => open.onClick());
    act(() => remove.onClick());
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('calls a row menu, a link and a label with the row they are given', () => {
    const { result } = renderHook(() =>
      useLiveRowProps<Row, string>({
        rowHref: (r) => `/rows/${r.id}`,
        accessibleRowLabel: (r) => `Row ${r.id}`,
        selectionLabel: (_r, column) => `Select ${column ?? 'row'}`,
      }),
    );
    expect(result.current.rowHref?.(row)).toBe('/rows/r1');
    expect(result.current.accessibleRowLabel(row)).toBe('Row r1');
    expect(result.current.selectionLabel(row, 'name')).toBe('Select name');
  });
});

describe('rowContentKey', () => {
  const base = { accessibleRowLabel: () => 'Row', selectionLabel: () => 'Select' };
  const item = { label: 'Open', onClick: () => {} };

  it('is equal while the callbacks produce the same labels, whatever their identity', () => {
    expect(rowContentKey(row, { ...base, rowMenu: () => [item] })).toBe(rowContentKey(row, { ...base, rowMenu: () => [{ ...item }] }));
  });

  it('changes with a menu label, its disabled or danger flag, the row link and the labels', () => {
    const key = rowContentKey(row, { ...base, rowMenu: () => [item] });
    expect(rowContentKey(row, { ...base, rowMenu: () => [{ ...item, disabled: true }] })).not.toBe(key);
    expect(rowContentKey(row, { ...base, rowMenu: () => [{ ...item, danger: true }] })).not.toBe(key);
    expect(rowContentKey(row, { ...base, rowMenu: () => [{ ...item, label: 'Close' }] })).not.toBe(key);
    expect(rowContentKey(row, { ...base, rowHref: () => '/x' })).not.toBe(key);
    expect(rowContentKey(row, { ...base, accessibleRowLabel: () => 'Other' })).not.toBe(key);
  });
});
