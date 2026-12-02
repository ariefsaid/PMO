import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// JOB-NAV-LOGIN-LANG (#3267): real switch + real resolver + real I18nProvider + real catalogues, on the real sign-in form.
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
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const m = /\/locales\/(\w+)\/(\w+)\.json/.exec(String(input));
    return { ok: true, json: async () => (m ? catalogue(m[1], m[2]) : {}) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetActiveLocale(); });

const page = () => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><I18nProvider><LoginPage /></I18nProvider></MemoryRouter>
  </QueryClientProvider>
);

async function expectFormText(lang: 'id' | 'en') {
  const c = lang === 'id' ? authId : authEn;
  await waitFor(() => expect(screen.getByRole('heading', { name: c.login.title })).toBeInTheDocument(), { timeout: 8000 });
  expect(document.documentElement.lang).toBe(lang);
}

async function expectForm(lang: 'id' | 'en') {
  const c = lang === 'id' ? authId : authEn;
  await waitFor(() => expect(screen.getByRole('heading', { name: c.login.title })).toBeInTheDocument(), { timeout: 8000 });
  expect(screen.getByLabelText(c.login.email)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: c.login.signIn })).toBeInTheDocument();
  expect(document.documentElement.lang).toBe(lang);
  expect(screen.getByRole('button', { name: lang === 'id' ? 'Bahasa Indonesia' : 'English' })).toHaveAttribute('aria-pressed', 'true');
}

it('switching language on the sign-in form re-renders heading, labels and actions both ways, keeping typed values', async () => {
  render(page());
  await expectForm('id');
  await userEvent.type(screen.getByLabelText(authId.login.email), 'a@b.test');
  await userEvent.click(screen.getByRole('button', { name: 'English' }));
  await expectForm('en');
  expect(screen.getByLabelText(authEn.login.email)).toHaveValue('a@b.test');
  await userEvent.click(screen.getByRole('button', { name: 'Bahasa Indonesia' }));
  await expectForm('id');
  expect(screen.getByLabelText(authId.login.email)).toHaveValue('a@b.test');
});

it('an explicit choice survives a reload', async () => {
  localStorage.setItem('login.language', 'en');
  render(page());
  await expectForm('en');
});

it('a signed-in profile locale stays authoritative on the sign-in page, and the switch is not offered as if it applied', async () => {
  localStorage.setItem('login.language', 'en');
  session.user = { locale: 'id', org_id: 'o' };
  render(page());
  await expectFormText('id');
  // #3267: the switch used to stay, and a tap showed English pressed while the form stayed Bahasa Indonesia.
  expect(screen.queryByRole('button', { name: 'English' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Bahasa Indonesia' })).not.toBeInTheDocument();
});
