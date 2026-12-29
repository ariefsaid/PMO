import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// JOB-NAV-LOGIN-LANG (#3267), stalled catalogue: real switch + real resolver + real I18nProvider + real catalogues, on the real sign-in form.
// Only the session and the network are faked. A fresh i18next engine, so the shipped bootstrap does the actual lazy loads.
vi.mock('i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('i18next')>();
  return { ...actual, default: actual.createInstance({ react: { useSuspense: false } }) };
});
const session = vi.hoisted(() => ({ user: null as null | { locale: string | null; org_id: string } }));
vi.mock('./useAuth', () => ({
  useAuth: () => ({ loading: false, session: null, currentUser: session.user, signInWithPassword: vi.fn(), signInWithMagicLink: vi.fn(), signInWithMicrosoft: vi.fn(), resendEmailConfirmation: vi.fn() }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ loading: false, session: null, currentUser: session.user }) }));
vi.mock('@/src/hooks/useOrgTerminology', () => ({ useApplyOrgTerminology: () => {} }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useApplyOrgRoleNames: () => {} }));
vi.mock('@/src/hooks/useOrgStageNames', () => ({ useApplyOrgStageNames: () => {} }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgDefaults: { getLocaleDefaults: async () => ({ defaultLocale: null, defaultNumberLocale: null, defaultTimezone: null }) } } }));

import LoginPage from './LoginPage';
import { I18nProvider } from '../lib/i18n/I18nProvider';
import { resetActiveLocale } from '../lib/locale/activeLocale';

const catalogue = (lng: string, ns: string) => JSON.parse(readFileSync(resolve(__dirname, `../../public/locales/${lng}/${ns}.json`), 'utf8'));
const authId = catalogue('id', 'auth');
const authEn = catalogue('en', 'auth');

beforeEach(() => {
  localStorage.clear();
  session.user = null;
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(['id-ID']);
  // A catalogue request that never answers (a stalled network or worker), as real fetch does: it ends only when aborted.
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const m = /\/locales\/(\w+)\/(\w+)\.json/.exec(String(input));
    if (m && m[1] === 'en') {
      return new Promise((_ok, fail) => init?.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError')), { once: true }));
    }
    return Promise.resolve({ ok: true, json: async () => (m ? catalogue(m[1], m[2]) : {}) });
  }));
});
afterEach(() => { vi.useRealTimers(); cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetActiveLocale(); });

const page = () => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><I18nProvider><LoginPage /></I18nProvider></MemoryRouter>
  </QueryClientProvider>
);

it('English tapped while the English catalogue never answers still ends in English: the pressed button and the form agree', async () => {
  localStorage.setItem('login.language', 'id');
  render(page());
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(authId.login.title), { timeout: 8000 });
  await userEvent.type(screen.getByLabelText(authId.login.email), 'a@b.test');
  // Fake timers from here, still moving with real time so user-event and waitFor work; the read's time limit is then skipped to.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await userEvent.click(screen.getByRole('button', { name: 'English' }));
  expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(authId.login.title);
  await act(() => vi.advanceTimersByTimeAsync(8000));
  // The unanswered read ends at its time limit; the form then shows the English source text rather than staying Indonesian.
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(authEn.login.title), { timeout: 8000 });
  expect(screen.getByLabelText(authEn.login.email)).toHaveValue('a@b.test');
});
