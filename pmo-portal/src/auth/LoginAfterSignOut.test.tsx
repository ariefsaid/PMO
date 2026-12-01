import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// #3267, owner's clarified report: the person was signed in, signed out, and on /login tapped a language.
// Real AuthProvider + useResolvedLocale + I18nProvider + LoginPage + real catalogues; only the Supabase client and the network are faked.
vi.mock('i18next', async (importOriginal) => {
  const actual = await importOriginal<typeof import('i18next')>();
  return { ...actual, default: actual.createInstance({ react: { useSuspense: false } }) };
});
const state = vi.hoisted(() => ({ session: null as unknown, profile: null as unknown, authChange: null as null | ((e: string, s: unknown) => void) }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: state.session } }),
      onAuthStateChange: (cb: (e: string, s: unknown) => void) => { state.authChange = cb; return { data: { subscription: { unsubscribe: () => {} } } }; },
      signOut: () => Promise.resolve({ error: null }),
    },
    rpc: () => Promise.resolve({ data: null, error: { message: 'none' } }),
    from: () => ({ select: () => ({ eq: () => ({ single: () => Promise.resolve({ data: state.profile, error: null }) }) }) }),
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgDefaults: { getLocaleDefaults: async () => ({ defaultLocale: null, defaultNumberLocale: null, defaultTimezone: null }) } } }));
vi.mock('@/src/hooks/useOrgTerminology', () => ({ useApplyOrgTerminology: () => {} }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useApplyOrgRoleNames: () => {} }));
vi.mock('@/src/hooks/useOrgStageNames', () => ({ useApplyOrgStageNames: () => {} }));

import LoginPage from './LoginPage';
import { AuthProvider } from './AuthProvider';
import { I18nProvider } from '../lib/i18n/I18nProvider';
import { resetActiveLocale } from '../lib/locale/activeLocale';
import { queryClient } from '../lib/queryClient';

const catalogue = (lng: string) => JSON.parse(readFileSync(resolve(__dirname, `../../public/locales/${lng}/auth.json`), 'utf8'));
const auth = { id: catalogue('id'), en: catalogue('en') };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const m = /\/locales\/(\w+)\/(\w+)\.json/.exec(String(input));
    return { ok: true, json: async () => (m && m[2] === 'auth' ? catalogue(m[1]) : {}) };
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); resetActiveLocale(); queryClient.clear(); });

const heading = (lang: 'id' | 'en') => waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(auth[lang].login.title), { timeout: 8000 });
const pressed = (lang: 'id' | 'en') => expect(screen.getByRole('button', { name: lang === 'id' ? 'Bahasa Indonesia' : 'English' })).toHaveAttribute('aria-pressed', 'true');

it.each([
  { profile: 'id', stored: null, browser: 'en-US', after: 'en' },
  { profile: 'en', stored: null, browser: 'id-ID', after: 'id' },
  { profile: 'id', stored: 'en', browser: 'id-ID', after: 'en' },
  { profile: 'en', stored: 'id', browser: 'en-US', after: 'id' },
] as const)('signed in as $profile, signed out, then the sign-in page follows the signed-out choice and both taps take effect (stored $stored, browser $browser)', async ({ profile, stored, browser, after }) => {
  if (stored) localStorage.setItem('login.language', stored);
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue([browser]);
  state.session = { user: { id: 'u1' } };
  state.profile = { id: 'u1', full_name: 'X', role: 'Project Manager', org_id: 'o1', locale: profile, number_locale: null, timezone: null };
  render(
    <QueryClientProvider client={queryClient}><AuthProvider><I18nProvider><MemoryRouter><LoginPage /></MemoryRouter></I18nProvider></AuthProvider></QueryClientProvider>,
  );
  await heading(profile);
  expect(screen.queryByRole('button', { name: 'English' })).not.toBeInTheDocument();

  await act(async () => { state.session = null; state.authChange?.('SIGNED_OUT', null); });
  await heading(after);
  pressed(after);
  const other = after === 'en' ? 'id' : 'en';
  await userEvent.type(screen.getByLabelText(auth[after].login.email), 'a@b.test');
  await userEvent.click(screen.getByRole('button', { name: other === 'id' ? 'Bahasa Indonesia' : 'English' }));
  await heading(other);
  pressed(other);
  expect(screen.getByLabelText(auth[other].login.email)).toHaveValue('a@b.test');
  await userEvent.click(screen.getByRole('button', { name: after === 'id' ? 'Bahasa Indonesia' : 'English' }));
  await heading(after);
  expect(document.documentElement.lang).toBe(after);
});
