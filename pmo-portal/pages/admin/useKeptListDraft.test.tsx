import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useKeptListDraft } from './useKeptListDraft';

type Row = { id: string; label: string; archived_at: string | null };
const saved: Row[] = [{ id: 'a', label: 'Electrical', archived_at: null }, { id: 'b', label: 'Civil', archived_at: null }];

const setup = () => {
  const updateItem = vi.fn(async ({ expected, patch }: { expected: Row; patch: object }) => ({ ...expected, ...patch }));
  const view = renderHook(({ data, isError }: { data: readonly Row[] | undefined; isError: boolean }) => useKeptListDraft({
    query: { data, isError, refetch: async () => ({ data, isError }) },
    canManage: true, add: vi.fn(), updateItem, message: String, loadError: 'load', onSaved: vi.fn(), countChanges: true,
  }), { initialProps: { data: saved as readonly Row[] | undefined, isError: false } });
  return { ...view, updateItem };
};
const labels = (r: ReturnType<typeof setup>['result']) => r.current.rows.map((row) => row.label);

describe('useKeptListDraft (#2989): a refetch never discards an edit', () => {
  it('keeps typed text, an open rename and a staged change, and holds the save, when the saved list moved', () => {
    const { result, rerender } = setup();
    act(() => {
      result.current.setNewLabel('Half typed');
      result.current.setEditing({ id: 'a', label: 'Elect' });
      result.current.stage({ key: 'archive-b', type: 'archive', id: 'b', archived: true });
    });
    expect(result.current).toMatchObject({ count: 3, blocked: false });
    rerender({ data: [saved[0], { ...saved[1], label: 'Changed elsewhere' }], isError: false });
    expect(result.current).toMatchObject({ newLabel: 'Half typed', editing: { id: 'a', label: 'Elect' }, count: 3, blocked: true });
    expect(result.current.rows[1]).toMatchObject({ label: 'Changed elsewhere', archived_at: 'draft' });
  });

  it('stays ready to save when the refetch brings the same list', () => {
    const { result, rerender } = setup();
    act(() => result.current.setNewLabel('Half typed'));
    rerender({ data: saved.map((row) => ({ ...row })), isError: false });
    expect(result.current).toMatchObject({ newLabel: 'Half typed', blocked: false });
  });

  it('keeps the edit and the rows through a failed read', () => {
    const { result, rerender } = setup();
    act(() => result.current.stage({ key: 'rename-a', type: 'rename', id: 'a', label: ' Power ' }));
    rerender({ data: undefined, isError: true });
    expect(labels(result)).toEqual(['Power', 'Civil']);
    expect(result.current.blocked).toBe(true);
    rerender({ data: saved, isError: false });
    expect(labels(result)).toEqual(['Power', 'Civil']);
    expect(result.current.blocked).toBe(false);
  });

  it('follows the saved list while nothing is edited', () => {
    const { result, rerender } = setup();
    rerender({ data: [{ ...saved[0], label: 'Changed elsewhere' }], isError: false });
    expect(labels(result)).toEqual(['Changed elsewhere']);
    expect(result.current.count).toBe(0);
  });
});
