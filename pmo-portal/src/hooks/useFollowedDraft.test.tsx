import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useFollowedDraft } from './useFollowedDraft';

const setup = (saved: Record<string, unknown>, keepEdits?: boolean) =>
  renderHook((props: { saved: Record<string, unknown>; keepEdits?: boolean }) => useFollowedDraft(props.saved, props.keepEdits), { initialProps: { saved, keepEdits } as { saved: Record<string, unknown>; keepEdits?: boolean } });

describe('useFollowedDraft (#2989)', () => {
  it('a background refetch under a typed edit keeps the edit and updates every other field', () => {
    const { result, rerender } = setup({ name: 'Goods', nameId: 'Barang' });
    act(() => result.current.setDraft((d) => ({ ...d, name: 'typed' })));
    rerender({ saved: { name: 'Remote', nameId: 'Jarak jauh' } });
    expect(result.current.draft).toEqual({ name: 'typed', nameId: 'Jarak jauh' });
    expect(result.current.baseline).toEqual({ name: 'Remote', nameId: 'Jarak jauh' });
  });

  it('follows the saved value while nothing is typed', () => {
    const { result, rerender } = setup({ name: 'Goods' });
    rerender({ saved: { name: 'Remote' } });
    expect(result.current.draft).toEqual({ name: 'Remote' });
  });

  it('keeps the edit through a new object with the same words', () => {
    const { result, rerender } = setup({ en: { singular: 'A', plural: 'B' } });
    act(() => result.current.setDraft({ en: { singular: 'typed', plural: 'B' } }));
    rerender({ saved: { en: { singular: 'A', plural: 'B' } } });
    expect(result.current.draft).toEqual({ en: { singular: 'typed', plural: 'B' } });
  });

  it('treats a field with parts as one field', () => {
    const { result, rerender } = setup({ en: { singular: 'A', plural: 'B' }, id: { singular: 'C', plural: 'D' } });
    act(() => result.current.setDraft((d) => ({ ...d, en: { singular: 'typed', plural: 'B' } })));
    rerender({ saved: { en: { singular: 'X', plural: 'Y' }, id: { singular: 'Z', plural: 'W' } } });
    expect(result.current.draft).toEqual({ en: { singular: 'typed', plural: 'B' }, id: { singular: 'Z', plural: 'W' } });
  });

  it('after an accepted save the draft is clean and follows the next refetch', () => {
    const { result, rerender } = setup({ name: 'Goods' });
    act(() => result.current.setDraft({ name: ' Hire ' }));
    act(() => result.current.accept({ name: ' Hire ' }));
    expect(result.current.baseline).toEqual({ name: ' Hire ' });
    rerender({ saved: { name: 'Hire' } });
    expect(result.current.draft).toEqual({ name: 'Hire' });
  });

  it('takes the saved value over an edit when edits are not kept', () => {
    const { result, rerender } = setup({ name: 'Goods' }, false);
    act(() => result.current.setDraft({ name: 'typed' }));
    rerender({ saved: { name: 'Remote' }, keepEdits: false });
    expect(result.current.draft).toEqual({ name: 'Remote' });
  });
});
