// #3570: one form, one person. The page only says what its content is; the hook restores, keeps and removes the device copy.
import { act, cleanup, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { auth: { onAuthStateChange: () => undefined } } }));

import { FORM_DRAFTS } from './store';
import { useFormDraft } from './useFormDraft';

type Who = Parameters<typeof useFormDraft>[0]['who'];
const h: { auth: Who } = { auth: null };

const signIn = (userId: string, orgId = 'org-1', at = 't1') => { h.auth = { currentUser: { org_id: orgId }, session: { user: { id: userId, last_sign_in_at: at } } } as Who; };
const isDraft = (d: unknown): d is { note: string } => typeof (d as { note?: unknown } | null)?.note === 'string';
const useNote = (props: { form?: string; enabled?: boolean } = {}) => {
  const [note, setNote] = useState('');
  const draft = useFormDraft({ who: h.auth, form: props.form ?? FORM_DRAFTS.expenseClaim, enabled: props.enabled, value: note ? { note } : null, isDraft, apply: (d) => setNote(d?.note ?? '') });
  return { note, setNote, draft };
};

describe('useFormDraft', () => {
  beforeEach(() => { localStorage.clear(); signIn('ana'); });
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('gives the text back after the page is lost, and keeps nothing once the form is empty', () => {
    const first = renderHook(() => useNote());
    expect(first.result.current.draft.restoredAt).toBeNull();
    act(() => first.result.current.setNote('Taxi'));
    first.unmount();
    const second = renderHook(() => useNote());
    expect(second.result.current.note).toBe('Taxi');
    expect(second.result.current.draft.restoredAt).toEqual(expect.any(Number));
    act(() => second.result.current.setNote(''));
    expect(localStorage).toHaveLength(0);
  });

  it.each([['person', () => signIn('budi')], ['organisation', () => signIn('ana', 'org-2')]])(
    'an open form never carries text to another %s', (_what, change) => {
      const { result, rerender } = renderHook(() => useNote());
      act(() => result.current.setNote('Private to Ana'));
      change();
      rerender();
      expect(result.current.note).toBe('');
      expect(Object.keys(localStorage)).toEqual(['pmo:form:v1:expense-claim:org-1:ana']);
      act(() => result.current.setNote('Theirs'));
      signIn('ana');
      rerender();
      expect(result.current.note).toBe('Private to Ana');
    });

  it('keeps the open text when the same person\'s sign-in time is refreshed', () => {
    const { result, rerender, unmount } = renderHook(() => useNote());
    act(() => result.current.setNote('Taxi'));
    signIn('ana', 'org-1', 't2');
    rerender();
    expect(result.current.note).toBe('Taxi');
    unmount();
    expect(renderHook(() => useNote()).result.current.note).toBe('Taxi');
  });

  it('writes nothing after a sign-out while the page is still on screen', () => {
    const { result, rerender } = renderHook(() => useNote());
    h.auth = null;
    rerender();
    act(() => result.current.setNote('Too late'));
    expect(localStorage).toHaveLength(0);
  });

  it('clear removes the copy and the notice, and typing again starts a new copy', () => {
    const first = renderHook(() => useNote());
    act(() => first.result.current.setNote('Taxi'));
    first.unmount();
    const { result } = renderHook(() => useNote());
    act(() => result.current.draft.clear());
    expect(localStorage).toHaveLength(0);
    expect(result.current.draft.restoredAt).toBeNull();
    act(() => result.current.setNote('Bus'));
    expect(localStorage).toHaveLength(1);
  });

  it('restores when the form opens later on the same page, and keeps nothing while it is closed', () => {
    const first = renderHook(() => useNote());
    act(() => first.result.current.setNote('Taxi'));
    first.unmount();
    const { result, rerender } = renderHook((p: { enabled: boolean }) => useNote(p), { initialProps: { enabled: false } });
    expect(result.current.note).toBe('');
    rerender({ enabled: true });
    expect(result.current.note).toBe('Taxi');
  });
});
