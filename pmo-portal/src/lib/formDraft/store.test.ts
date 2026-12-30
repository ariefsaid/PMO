// @vitest-environment jsdom
// #3570: the device copies of unsaved forms belong to one person in one organisation in one sign-in, and a sign-out removes all of them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ listeners: [] as Array<(event: string) => void> }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { auth: { onAuthStateChange: (cb: (event: string) => void) => { h.listeners.push(cb); return { data: { subscription: { unsubscribe: () => undefined } } }; } } } }));

import { FORM_DRAFT_MAX_AGE_MS, FORM_DRAFTS, clearFormDraft, loadFormDraft, saveFormDraft, watchSignOutForFormDrafts, type FormDraftScope } from './store';

type Draft = { title: string };
const isDraft = (d: unknown): d is Draft => typeof (d as Draft | null)?.title === 'string';
const ana: FormDraftScope = { form: FORM_DRAFTS.expenseClaim, orgId: 'org-1', userId: 'ana', signInAt: 't1' };

describe('form draft store', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('gives a copy back only to the same person, organisation, form and sign-in', () => {
    saveFormDraft(ana, { title: 'Taxi' });
    expect(loadFormDraft(ana, isDraft)?.draft).toEqual({ title: 'Taxi' });
    expect(loadFormDraft({ ...ana, userId: 'budi' }, isDraft)).toBeNull();
    expect(loadFormDraft({ ...ana, orgId: 'org-2' }, isDraft)).toBeNull();
    expect(loadFormDraft({ ...ana, form: FORM_DRAFTS.purchaseRequest }, isDraft)).toBeNull();
    expect(loadFormDraft(ana, isDraft)?.draft).toEqual({ title: 'Taxi' });
    expect(loadFormDraft({ ...ana, signInAt: 't2' }, isDraft)).toBeNull();
    expect(localStorage).toHaveLength(0); // the copy of an earlier sign-in is removed, not only hidden
  });

  it('drops a copy that is too old or does not have the shape of the form', () => {
    saveFormDraft(ana, { title: 'Old' }, 0);
    expect(loadFormDraft(ana, isDraft, FORM_DRAFT_MAX_AGE_MS + 1)).toBeNull();
    saveFormDraft(ana, { other: 1 });
    expect(loadFormDraft(ana, isDraft)).toBeNull();
    expect(localStorage).toHaveLength(0);
  });

  it('clears one form and leaves an unrelated copy', () => {
    const other = { ...ana, form: FORM_DRAFTS.purchaseRequest };
    saveFormDraft(ana, { title: 'Taxi' });
    saveFormDraft(other, { title: 'Cable' });
    clearFormDraft(ana);
    expect(loadFormDraft(ana, isDraft)).toBeNull();
    expect(loadFormDraft(other, isDraft)?.draft).toEqual({ title: 'Cable' });
  });

  it('a sign-out removes every kept form, the site report copies included, and leaves other device settings', () => {
    watchSignOutForFormDrafts();
    watchSignOutForFormDrafts();
    expect(h.listeners).toHaveLength(1);
    for (const form of Object.values(FORM_DRAFTS)) saveFormDraft({ ...ana, form }, { title: 'x' });
    localStorage.setItem('pmo:dsr:v1:draft:org-1:ana:r1', '{}');
    localStorage.setItem('pmo:theme', 'dark');
    h.listeners[0]('TOKEN_REFRESHED');
    expect(localStorage).toHaveLength(Object.keys(FORM_DRAFTS).length + 2);
    h.listeners[0]('SIGNED_OUT');
    expect(localStorage).toHaveLength(1);
    expect(localStorage.getItem('pmo:theme')).toBe('dark');
  });
});
