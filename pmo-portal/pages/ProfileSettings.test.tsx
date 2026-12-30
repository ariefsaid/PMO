import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, act, fireEvent } from '@testing-library/react';
import React from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { axeViolations } from '@/src/components/__tests__/axe';
import enCatalogue from '../public/locales/en/common.json';
import idCatalogue from '../public/locales/id/common.json';

// ── Mocks ──────────────────────────────────────────────────────────────────
const { setLocalePreferences, refreshMock, resolvedLocaleState, orgDefaultsState } = vi.hoisted(() => ({
  setLocalePreferences: vi.fn(),
  refreshMock: vi.fn(),
  resolvedLocaleState: {
    current: { locale: 'en', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' },
  },
  orgDefaultsState: {
    current: {
      defaultLocale: null as string | null,
      defaultNumberLocale: null as string | null,
      defaultTimezone: 'Asia/Jakarta' as string | null,
    },
  },
}));

let currentUserState: Record<string, unknown> | null = null;

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    session: null,
    currentUser: currentUserState,
    role: currentUserState?.role ?? null,
    loading: false,
    profileError: null,
    profileErrorKind: null,
    signInWithPassword: vi.fn(),
    signInWithMagicLink: vi.fn(),
    signInWithMicrosoft: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn(),
    resendEmailConfirmation: vi.fn(),
    signOut: vi.fn(),
    refreshCurrentUser: refreshMock,
  }),
}));

// The email switch has its own test; here its read simply answers.
vi.mock('@/src/lib/repositories/emailNotifications', () => ({ emailNotificationsRepository: { getMyOptOut: vi.fn(async () => false), setMyOptOut: vi.fn(async () => undefined) } }));
vi.mock('@/src/lib/repositories/profilePreferences', () => ({
  profilePreferencesRepository: { setLocalePreferences },
}));

vi.mock('@/src/hooks/useResolvedLocale', () => ({
  useResolvedLocale: () => resolvedLocaleState.current,
  useOrgLocaleDefaults: () => orgDefaultsState.current,
}));

import ProfileSettings from './ProfileSettings';

beforeEach(() => {
  delete document.documentElement.dataset.textSize;
  localStorage.removeItem('text-size');
  setLocalePreferences.mockReset();
  refreshMock.mockReset();
  resolvedLocaleState.current = { locale: 'en', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };
  orgDefaultsState.current = { defaultLocale: null, defaultNumberLocale: null, defaultTimezone: 'Asia/Jakarta' };
  currentUserState = {
    id: 'user-123',
    full_name: 'Alice Manager',
    role: 'Project Manager',
    email: 'pm@acme.test',
    org_id: 'org-1',
    // Distinctive values ensure the page does not quietly rewrite independent preferences.
    number_locale: 'id-ID',
    timezone: 'Asia/Jakarta',
  };
});

function renderPage() {
  return render(<MemoryRouter initialEntries={['/profile']}><Link to="/next">Continue</Link><Routes><Route path="/profile" element={<ProfileSettings />} /><Route path="/next" element={<p>Next page</p>} /></Routes></MemoryRouter>);
}

function languageSelect() {
  return screen.getByLabelText(/interface language/i) as HTMLSelectElement;
}

describe('ProfileSettings (profile language settings slice)', () => {
  it('applies text size on Save and remembers it on this device', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/text size/i), { target: { value: 'larger' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(document.documentElement.dataset.textSize).toBe('larger'));
    expect(document.documentElement.dataset.textSize).toBe('larger');
    expect(localStorage.getItem('text-size')).toBe('larger');
  });

  it('UIP-012: the preferences are keyboard-focusable', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: /profile & preferences/i })).toBeInTheDocument();

    languageSelect().focus();
    expect(document.activeElement).toBe(languageSelect());
    expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
  });

  it('C10 ProfileSettings.tsx:307,81: Save is disabled until a preference changes', () => {
    renderPage();
    const save = screen.getByRole('button', { name: /^save$/i });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/text size/i), { target: { value: 'larger' } });
    expect(save).toBeEnabled();

    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    expect(save).toBeEnabled();
  });

  it('C10 ProfileSettings.tsx:307: a disabled Save says why, and the reason leaves with the first change', () => {
    renderPage();
    const save = screen.getByRole('button', { name: /^save$/i });

    // Clean: the button is disabled AND describes itself, so the why is not colour-only.
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('No changes to save');
    expect(screen.getByText('No changes to save')).toBeVisible();

    // Touching a stored preference both enables Save and retires the note.
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    expect(save).toBeEnabled();
    expect(save).not.toHaveAccessibleDescription('No changes to save');
    expect(screen.queryByText('No changes to save')).not.toBeInTheDocument();
  });

  it('asks before leaving changed profile preferences and Stay keeps the selection', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('link', { name: 'Continue' }));
    const discard = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    fireEvent.click(within(discard).getByRole('button', { name: 'Keep editing' }));
    expect(languageSelect()).toHaveValue('id');
    expect(screen.queryByText('Next page')).not.toBeInTheDocument();
    expect(setLocalePreferences).not.toHaveBeenCalled();
  });

  it('exposes exactly the three language options and reflects the current stored choice', () => {
    // Inherit (NULL)
    currentUserState = { ...currentUserState, locale: null };
    const { unmount } = renderPage();
    const select = languageSelect();
    const options = within(select).getAllByRole('option');
    // AC-PLC-001: the inherit option names the inherited org value (no org default → English).
    expect(options.map((o) => o.textContent)).toEqual([
      'Organization default — English',
      'Bahasa Indonesia',
      'English',
    ]);
    expect(select).toHaveValue('inherit');
    unmount();

    // Explicit Bahasa Indonesia
    currentUserState = { ...currentUserState, locale: 'id' };
    renderPage();
    expect(languageSelect()).toHaveValue('id');
  });

  it('renders an explicit English choice as the current stored value', () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    renderPage();
    expect(languageSelect()).toHaveValue('en');
  });

  it('C10 ProfileSettings.tsx:321-327: the saved status appears only once the profile refresh completes', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    setLocalePreferences.mockResolvedValue(undefined);
    let resolveRefresh!: (value: { error: null }) => void;
    refreshMock.mockReturnValue(new Promise((resolve) => { resolveRefresh = resolve; }));

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'inherit' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => expect(setLocalePreferences).toHaveBeenCalledWith('user-123', {
      locale: null,
      numberLocale: 'id-ID',
      timezone: 'Asia/Jakarta',
    }));
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/preferences saved/i)).not.toBeInTheDocument();
    await act(async () => resolveRefresh({ error: null }));
    expect(await screen.findByRole('status')).toHaveTextContent('Preferences saved');
  });

  it('disables the select and save button and shows a saving status while the write is pending', async () => {
    let resolveDAL!: () => void;
    setLocalePreferences.mockImplementation(
      () => new Promise<void>((res) => (resolveDAL = () => res()))
    );
    refreshMock.mockResolvedValue({ error: null });

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(languageSelect()).toBeDisabled();
    expect(screen.getByRole('button', { name: /^save$/i })).toBeDisabled();
    expect(screen.getByText(/saving your preference/i)).toBeInTheDocument();
    expect(screen.queryByText(/preferences saved/i)).not.toBeInTheDocument();

    await act(async () => resolveDAL());
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/preferences saved/i));
  });

  it('shows an assertive error and no success when the database write rejects', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    setLocalePreferences.mockRejectedValue(new Error('db write failed'));
    refreshMock.mockResolvedValue({ error: null });

    renderPage();
    fireEvent.change(screen.getByLabelText(/number format/i), { target: { value: 'en-US' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/could not save your preference/i));
    expect(screen.getByRole('alert')).not.toHaveTextContent(/db write failed/i);
    expect(screen.queryByText(/preferences saved/i)).not.toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
    // The chosen value stays retryable after an error (select re-enabled).
    expect(languageSelect()).not.toBeDisabled();
    expect(languageSelect()).toHaveValue('en');
  });

  it('C1: shows the classified refusal detail beside Save and keeps the chosen preferences', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    setLocalePreferences.mockRejectedValue(Object.assign(new Error('duplicate account'), { code: '23505' }));
    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Another record already uses one of these values.');
    expect(languageSelect()).toHaveValue('id');
    expect(screen.queryByText(/duplicate account/i)).not.toBeInTheDocument();
  });

  it('reports a successful save separately when the profile refresh fails after a successful write', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    setLocalePreferences.mockResolvedValue(undefined);
    refreshMock.mockResolvedValue({ error: 'profile refresh failed' });

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    // The write LANDED: the save is reported as saved (role=status), never as a failed save —
    // the preferences persist and will apply on a future session even while this one is stale.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/preferences saved/i));
    expect(screen.queryByText(/could not save your preference/i)).not.toBeInTheDocument();
    // A scoped retry lets the user re-attempt the session refresh.
    const retry = screen.getByRole('button', { name: /retry refresh/i });
    refreshMock.mockResolvedValue({ error: null });
    fireEvent.click(retry);
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(2));
  });

  it('is axe-clean (WCAG AA) including the labelled control and live feedback', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    const { container } = renderPage();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /profile & preferences/i })).toBeInTheDocument()
    );
    const { blocking } = await axeViolations(container);
    expect(blocking).toEqual([]);
  });
});

describe('ProfileSettings personal locale preferences', () => {
  it('AC-PLC-001: shows stored inheritance separately from effective defaults and offers number previews', () => {
    currentUserState = {
      ...currentUserState,
      locale: null,
      number_locale: null,
      timezone: null,
    };
    resolvedLocaleState.current = { locale: 'en', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };

    renderPage();

    expect(languageSelect()).toHaveValue('inherit');
    expect(screen.getByLabelText(/number format/i)).toHaveValue('inherit');
    expect(screen.getByRole('combobox', { name: /timezone/i })).toHaveTextContent(/organization default/i);
    expect(within(languageSelect()).getByRole('option', { name: 'Organization default — English' })).toHaveValue('inherit');
    // #684: the ONE labelled preview reflects the pending (here: inherited) choice — English,
    // not the currently effective saved convention ('id-ID' per resolvedLocaleState above).
    expect(screen.getByText('Preview: 1,234,567.89')).toBeInTheDocument();
  });

  it('AC-PLC-001 (#684): the number-format preview reflects the PENDING choice, not the saved effective value', () => {
    currentUserState = { ...currentUserState, locale: 'en', number_locale: 'en-US', timezone: 'Asia/Jakarta' };
    resolvedLocaleState.current = { locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' };

    renderPage();
    expect(screen.getByText('Preview: 1,234,567.89')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/number format/i), { target: { value: 'id-ID' } });

    // The preview updates immediately, before Save is pressed…
    expect(screen.getByText('Preview: 1.234.567,89')).toBeInTheDocument();
    // …while the saved convention is unchanged until save + refresh.
    expect(resolvedLocaleState.current.numberLocale).toBe('en-US');
  });

  it('AC-PLC-001: names the organization timezone on Organization default, not the user override', async () => {
    currentUserState = { ...currentUserState, timezone: 'UTC' };
    resolvedLocaleState.current = { locale: 'en', numberLocale: 'id-ID', timezone: 'UTC' };
    orgDefaultsState.current = { defaultLocale: null, defaultNumberLocale: null, defaultTimezone: 'Asia/Jakarta' };

    renderPage();
    fireEvent.click(screen.getByRole('combobox', { name: /timezone/i }));

    expect(await screen.findByRole('option', { name: /organization default — Asia\/Jakarta/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /organization default — UTC/i })).not.toBeInTheDocument();
  });

  it('AC-PLC-001: names the inherited organization language and number format on Organization default, even with explicit overrides selected', () => {
    // The user overrides both; the organization says English + English grouping.
    currentUserState = { ...currentUserState, locale: 'id', number_locale: 'id-ID', timezone: 'UTC' };
    resolvedLocaleState.current = { locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' };
    orgDefaultsState.current = { defaultLocale: 'en', defaultNumberLocale: 'en-US', defaultTimezone: 'Asia/Jakarta' };

    renderPage();

    expect(languageSelect()).toHaveValue('id');
    expect(within(languageSelect()).getByRole('option', { name: 'Organization default — English' })).toHaveValue('inherit');
    const numberSelect = screen.getByLabelText(/number format/i) as HTMLSelectElement;
    expect(numberSelect).toHaveValue('id-ID');
    expect(within(numberSelect).getByRole('option', { name: 'Organization default — 1,234,567.89' })).toHaveValue('inherit');
  });

  it('AC-PLC-001: an inherited number format with no organization number default follows the language it would derive from', () => {
    // No org number default: the inherited convention derives from the language (resolveLocale).
    currentUserState = { ...currentUserState, locale: null, number_locale: null, timezone: null };
    resolvedLocaleState.current = { locale: 'id', numberLocale: 'id', timezone: 'Asia/Jakarta' };
    orgDefaultsState.current = { defaultLocale: 'id', defaultNumberLocale: null, defaultTimezone: 'Asia/Jakarta' };

    renderPage();

    expect(within(languageSelect()).getByRole('option', { name: 'Organization default — Bahasa Indonesia' })).toBeInTheDocument();
    const numberSelect = screen.getByLabelText(/number format/i) as HTMLSelectElement;
    expect(within(numberSelect).getByRole('option', { name: 'Organization default — 1.234.567,89' })).toBeInTheDocument();

    // Choosing English as the language changes what "Organization default" number format would give.
    fireEvent.change(languageSelect(), { target: { value: 'en' } });
    expect(within(numberSelect).getByRole('option', { name: 'Organization default — 1,234,567.89' })).toBeInTheDocument();
  });

  it('AC-PLC-001: keeps explicit choices explicit when they match organization defaults', () => {
    currentUserState = { ...currentUserState, locale: 'en', number_locale: 'id-ID', timezone: 'Asia/Jakarta' };
    resolvedLocaleState.current = { locale: 'en', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };

    renderPage();

    expect(languageSelect()).toHaveValue('en');
    expect(screen.getByLabelText(/number format/i)).toHaveValue('id-ID');
    expect(screen.getByRole('combobox', { name: /timezone/i })).toHaveTextContent(/Asia\/Jakarta/i);
  });

  it('AC-PLC-002: saves all three preferences in one write and waits for profile refresh', async () => {
    currentUserState = { ...currentUserState, locale: 'en', number_locale: 'id-ID', timezone: 'Asia/Jakarta' };
    resolvedLocaleState.current = { locale: 'en', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' };
    setLocalePreferences.mockResolvedValue(undefined);
    let resolveRefresh!: (value: { error: null }) => void;
    refreshMock.mockReturnValue(new Promise((resolve) => { resolveRefresh = resolve; }));

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'en' } });
    fireEvent.change(screen.getByLabelText(/number format/i), { target: { value: 'inherit' } });
    fireEvent.click(screen.getByRole('combobox', { name: /timezone/i }));
    fireEvent.change(await screen.findByRole('combobox', { name: /search timezones/i }), { target: { value: 'Asia/Jakarta' } });
    fireEvent.click(await screen.findByRole('option', { name: 'Asia/Jakarta' }));
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => expect(setLocalePreferences).toHaveBeenCalledWith('user-123', {
      locale: 'en',
      numberLocale: null,
      timezone: 'Asia/Jakarta',
    }));
    expect(setLocalePreferences).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/preferences saved/i)).not.toBeInTheDocument();
    await act(async () => resolveRefresh({ error: null }));
    expect(await screen.findByRole('status')).toHaveTextContent(/preferences saved/i);
  });

  it('AC-PLC-003: preserves choices and shows an accessible retry error after write or refresh failure', async () => {
    currentUserState = { ...currentUserState, locale: null, number_locale: null, timezone: null };
    setLocalePreferences.mockRejectedValueOnce(new Error('write failed'));

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(languageSelect()).toHaveValue('id');
    expect(screen.queryByText(/preferences saved/i)).not.toBeInTheDocument();

    setLocalePreferences.mockResolvedValueOnce(undefined);
    refreshMock.mockResolvedValueOnce({ error: 'refresh failed' });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    // The write landed: reported as saved with a stale-session notice — not a failed save.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/preferences saved/i));
    expect(languageSelect()).toHaveValue('id');
    expect(screen.getByRole('alert')).toHaveTextContent(/refreshing this session failed/i);
  });

  it('AC-PLC-003: a failed write keeps the choices, then a retry succeeds with exactly one success and one refresh', async () => {
    currentUserState = { ...currentUserState, locale: null, number_locale: null, timezone: null };
    setLocalePreferences.mockRejectedValueOnce(new Error('write failed')).mockResolvedValueOnce(undefined);
    refreshMock.mockResolvedValue({ error: null });

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.change(screen.getByLabelText(/number format/i), { target: { value: 'en-US' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    // Failure: accessible alert, choices intact, no refresh, no success.
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not save your preference/i);
    expect(languageSelect()).toHaveValue('id');
    expect(screen.getByLabelText(/number format/i)).toHaveValue('en-US');
    expect(refreshMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/preferences saved/i)).not.toBeInTheDocument();

    // Retry with the same retained choices.
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/preferences saved/i));

    expect(setLocalePreferences).toHaveBeenCalledTimes(2);
    expect(setLocalePreferences).toHaveBeenLastCalledWith('user-123', { locale: 'id', numberLocale: 'en-US', timezone: null });
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText(/preferences saved/i)).toHaveLength(1);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('AC-PLC-006: rejects an invalid timezone before any profile preference write', async () => {
    currentUserState = { ...currentUserState, locale: 'en', number_locale: 'en-US', timezone: 'Not/A_Time_Zone' };
    setLocalePreferences.mockResolvedValue(undefined);

    renderPage();
    fireEvent.change(languageSelect(), { target: { value: 'id' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(setLocalePreferences).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe('ProfileSettings localized labels (AC-ACCT-006)', () => {
  it('renders the catalogue English heading when the interface language is English', async () => {
    currentUserState = { ...currentUserState, locale: 'en' };
    const instance = i18next.createInstance();
    await instance.init({
      lng: 'en',
      fallbackLng: 'en',
      ns: 'common',
      defaultNS: 'common',
      resources: {
        en: { common: enCatalogue },
        id: { common: idCatalogue },
      },
      interpolation: { escapeValue: false },
    });
    render(
      <MemoryRouter><I18nextProvider i18n={instance}>
        <ProfileSettings />
      </I18nextProvider></MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Profile & preferences' })).toBeInTheDocument()
    );
  });

  it('renders the catalogue Bahasa heading when the interface language is Bahasa Indonesia', async () => {
    currentUserState = { ...currentUserState, locale: 'id' };
    const instance = i18next.createInstance();
    await instance.init({
      lng: 'id',
      fallbackLng: 'en',
      ns: 'common',
      defaultNS: 'common',
      resources: {
        en: { common: enCatalogue },
        id: { common: idCatalogue },
      },
      interpolation: { escapeValue: false },
    });
    render(
      <MemoryRouter><I18nextProvider i18n={instance}>
        <ProfileSettings />
      </I18nextProvider></MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Profil & preferensi' })).toBeInTheDocument()
    );
  });

  it('T2 #3478: renders inside the settings page template, the fields as setting rows in sections', async () => {
    const { container } = renderPage();
    expect(screen.getByRole('heading', { level: 1, name: /profile & preferences/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'On this page' })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-settings-section]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('[data-slot="setting-row"]').length).toBeGreaterThanOrEqual(5);
    expect(await screen.findByRole('tab', { name: 'Language and format' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'On this device' })).toBeInTheDocument();
  });
});
