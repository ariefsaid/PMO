import { analyticsClient } from '@/src/lib/analytics/client';
import { __resetJobsForTests } from '@/src/lib/analytics/jobs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import administrationEn from '../../public/locales/en/administration.json';
import administrationId from '../../public/locales/id/administration.json';

const h = vi.hoisted(() => ({ get: vi.fn(), timezone: vi.fn(), save: vi.fn(), toast: vi.fn(), canManage: true }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { orgSettings: {
  getProjectNumberPattern: h.get,
  getProjectNumberTimezone: h.timezone,
  setProjectNumberPattern: h.save,
} } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string, entity: string) => h.canManage && action === 'manage' && entity === 'orgProjectNumbering' }));
vi.mock('@/src/components/blocks/Toast', async (original) => {
  const actual = await original() as Record<string, unknown>;
  return { ...actual, useToast: () => ({ toast: h.toast }), useOptionalToast: () => ({ toast: h.toast }) };
});

import OrgProjectNumberPattern from './OrgProjectNumberPattern';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <Link to="/next">Continue</Link>
      <Routes>
        <Route path="/settings" element={<QueryClientProvider client={queryClient}><ToastProvider><OrgProjectNumberPattern /></ToastProvider></QueryClientProvider>} />
        <Route path="/next" element={<p>Next page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.get.mockResolvedValue(null);
  h.timezone.mockResolvedValue({ timezone: 'UTC' });
  h.save.mockResolvedValue(undefined);
  h.canManage = true;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetActiveLocale();
});

describe('AC-CODE-001 organisation PMO number pattern', () => {
  it('asks before leaving a changed pattern and Stay keeps the typed value', async () => {
    renderPanel();
    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    await userEvent.clear(input);
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });

    await userEvent.click(screen.getByRole('link', { name: 'Continue' }));
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: /project number pattern/i })).toHaveValue('PRE-{CLIENT}-{YY}-{SEQ4}');
    expect(screen.queryByText('Next page')).not.toBeInTheDocument();
  });

  it('#2092 AC1: the pattern is a code template, so spellcheck is off', async () => {
    renderPanel();
    expect(await screen.findByRole('textbox', { name: /project number pattern/i })).toHaveAttribute('spellcheck', 'false');
  });

  it('loads the system pattern, validates tokens inline, and saves a valid custom pattern', async () => {
    renderPanel();
    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    expect(input).toHaveValue('PRJ-{YY}-{SEQ4}');
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    expect(screen.queryByText(/include \{SEQ4\} exactly once/i, { selector: '[role="alert"]' })).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}' } });
    expect(screen.getByText(/include \{SEQ4\} exactly once/i, { selector: '[role="alert"]' })).toHaveTextContent(/include \{SEQ4\} exactly once/i);
    expect(screen.getByRole('button', { name: /save pattern/i })).toBeDisabled();
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    const save = screen.getByRole('button', { name: /save pattern/i });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(h.save).toHaveBeenCalledWith('PRE-{CLIENT}-{YY}-{SEQ4}'));
    expect(h.toast).toHaveBeenCalledWith(expect.stringMatching(/updated/i), expect.any(String), 'success');
  });

  it('records ADM-5 completion only after the shared save succeeds on retry', async () => {
    __resetJobsForTests();
    const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
    const events = () => capture.mock.calls.filter(([name]) => name === 'user_job_started' || name === 'user_job_done');
    h.save.mockRejectedValueOnce(new Error('failed'));
    try {
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
      render(<MemoryRouter><QueryClientProvider client={queryClient}><ToastProvider><SettingsSaveProvider administration><OrgProjectNumberPattern /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
      const input = await screen.findByRole('textbox', { name: /project number pattern/i });
      fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
      await screen.findByRole('alert');
      expect(input).toHaveValue('PRE-{CLIENT}-{YY}-{SEQ4}');
      expect(events()).toEqual([['user_job_started', { job_id: 'ADM-5' }]]);
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      await waitFor(() => expect(h.toast).toHaveBeenCalledWith('Changes saved', undefined, 'success'));
      expect(events()).toEqual([
        ['user_job_started', { job_id: 'ADM-5' }],
        ['user_job_done', { job_id: 'ADM-5', duration_ms: expect.any(Number) }],
      ]);
    } finally {
      capture.mockRestore();
      __resetJobsForTests();
    }
  });

  it('announces only the shared success after a shared save', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<MemoryRouter><QueryClientProvider client={queryClient}><ToastProvider><SettingsSaveProvider administration><OrgProjectNumberPattern /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('Changes saved', undefined, 'success'));
    expect(h.save).toHaveBeenCalledWith('PRE-{CLIENT}-{YY}-{SEQ4}');
    expect(h.toast).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['system default', 'PRJ-{YY}-{SEQ4}', 'UTC', 'Asia/Jakarta', '26', 'PRJ-26-0312'],
    ['custom pattern', 'PRE-{CLIENT}-{YY}-{SEQ4}', 'UTC', 'Asia/Jakarta', '26', 'PRE-NSN-26-0312'],
    ['system default', 'PRJ-{YY}-{SEQ4}', 'Asia/Jakarta', 'UTC', '27', 'PRJ-27-0312'],
    ['custom pattern', 'PRE-{CLIENT}-{YY}-{SEQ4}', 'Asia/Jakarta', 'UTC', '27', 'PRE-NSN-27-0312'],
  ])('AC-UWC-002: %s preview follows org timezone %s, not viewer timezone %s', async (_kind, pattern, timezone, viewerTimezone, year, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T18:00:00Z'));
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: viewerTimezone });
    h.get.mockResolvedValue(pattern === 'PRJ-{YY}-{SEQ4}' ? null : pattern);
    h.timezone.mockResolvedValue({ timezone });
    renderPanel();

    expect(await screen.findByTestId('org-project-number-pattern-preview')).toHaveTextContent(expected);
    expect(screen.getByTestId('org-project-number-pattern-preview')).toHaveTextContent(`-${year}-`);
  });

  it('AC-UWC-003: keeps pattern editing and save available while org timezone is pending, then restores preview', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T18:00:00Z'));
    let resolveTimezone!: (value: { timezone: string | null }) => void;
    h.timezone.mockReturnValue(new Promise((resolve) => { resolveTimezone = resolve; }));
    renderPanel();

    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    expect(screen.getByText('Checking organisation year…')).toBeInTheDocument();
    expect(screen.queryByTestId('org-project-number-pattern-preview')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    expect(screen.getByRole('button', { name: /save pattern/i })).toBeEnabled();

    await act(async () => resolveTimezone({ timezone: 'UTC' }));
    expect(await screen.findByTestId('org-project-number-pattern-preview')).toHaveTextContent('PRE-NSN-26-0312');
  });

  it.each([
    ['query error', 'reject'],
    ['unusable timezone', 'invalid'],
    ['missing timezone data', 'missing'],
  ])('AC-UWC-003: %s stays unavailable until the preview-only retry succeeds', async (_state, outcome) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T18:00:00Z'));
    if (outcome === 'reject') h.timezone.mockRejectedValueOnce(new Error('timezone read failed'));
    else if (outcome === 'invalid') h.timezone.mockResolvedValueOnce({ timezone: 'Not/A_Real_Zone' });
    else h.timezone.mockResolvedValueOnce(undefined);
    h.timezone.mockResolvedValueOnce({ timezone: 'UTC' });
    renderPanel();

    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    expect(await screen.findByText('Preview unavailable')).toBeInTheDocument();
    expect(screen.queryByTestId('org-project-number-pattern-preview')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    expect(screen.getByRole('button', { name: /save pattern/i })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: /retry preview/i }));
    expect(await screen.findByTestId('org-project-number-pattern-preview')).toHaveTextContent('PRE-NSN-26-0312');
    expect(screen.getByRole('button', { name: /save pattern/i })).toBeEnabled();
  });

  it('AC-UWC-002: a successfully read null org timezone uses the server UTC fallback', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T18:00:00Z'));
    h.timezone.mockResolvedValue({ timezone: null });
    renderPanel();

    expect(await screen.findByTestId('org-project-number-pattern-preview')).toHaveTextContent('PRJ-26-0312');
  });

  it('shows only the effective pattern and Admin-only explanation to a non-Admin', async () => {
    h.canManage = false;
    h.get.mockResolvedValue('PRE-{CLIENT}-{YY}-{SEQ4}');
    renderPanel();
    expect(await screen.findByTestId('org-project-number-pattern-readonly')).toHaveTextContent('PRE-{CLIENT}-{YY}-{SEQ4}');
    expect(screen.getByTestId('org-project-number-pattern-readonly')).toHaveTextContent(/only an admin/i);
    expect(screen.queryByRole('textbox', { name: /project number pattern/i })).not.toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
  });

  it('UX-075: describes the built-in pattern as valid without a client segment and a custom pattern as requiring all three tokens', async () => {
    renderPanel();
    await screen.findByRole('textbox', { name: /project number pattern/i });
    expect(screen.getByText(/the default is PRJ-\{YY\}-\{SEQ4\}/i)).toBeInTheDocument();
    expect(screen.getByText(/a custom pattern uses \{CLIENT\}, \{YY\} and \{SEQ4\} once each/i)).toBeInTheDocument();
  });

  it('UX-075: shows a supported-token preview for the saved default pattern', async () => {
    renderPanel();
    await screen.findByRole('textbox', { name: /project number pattern/i });
    const year = String(new Date().getFullYear() % 100).padStart(2, '0');
    const preview = screen.getByTestId('org-project-number-pattern-preview');
    expect(preview).toHaveTextContent(/^Preview: PRJ-/);
    expect(preview).toHaveTextContent(`PRJ-${year}-0312`);
    expect(preview).toHaveTextContent(/assigned when a project is created/i);
  });

  it('UX-075: updates the preview while a custom pattern is typed and hides it when the draft is invalid', async () => {
    renderPanel();
    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    const year = String(new Date().getFullYear() % 100).padStart(2, '0');
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    expect(screen.getByTestId('org-project-number-pattern-preview')).toHaveTextContent(`PRE-NSN-${year}-0312`);
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}' } });
    expect(screen.queryByTestId('org-project-number-pattern-preview')).not.toBeInTheDocument();
  });

  it('reports a save failure without changing the effective value', async () => {
    h.save.mockRejectedValue(new Error('write failed'));
    renderPanel();
    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}-{SEQ4}' } });
    fireEvent.click(screen.getByRole('button', { name: /save pattern/i }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.any(String), expect.any(String), 'warning'));
    expect(input).toHaveValue('PRE-{CLIENT}-{YY}-{SEQ4}');
  });

  it('offers retry on load failure rather than showing a guessed setting', async () => {
    h.get.mockRejectedValue(new Error('unavailable'));
    renderPanel();
    expect(await screen.findByText(/The project number pattern could not be loaded/i)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /project number pattern/i })).not.toBeInTheDocument();
  });
});

describe('C4: the pattern error is a translated sentence, not a hardcoded English string', () => {
  async function renderIndonesianPanel() {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: 'id',
      fallbackLng: false,
      defaultNS: 'administration',
      ns: ['administration'],
      resources: {
        en: { administration: administrationEn },
        id: { administration: administrationId },
      },
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    return render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/settings']}>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <OrgProjectNumberPattern />
            </ToastProvider>
          </QueryClientProvider>
        </MemoryRouter>
      </I18nextProvider>,
    );
  }

  it('an Indonesian admin reads the remedy in Indonesian, with the token named as the field writes it', async () => {
    await renderIndonesianPanel();
    const input = await screen.findByRole('textbox', { name: /project number pattern/i });
    fireEvent.change(input, { target: { value: 'PRE-{CLIENT}-{YY}' } });
    const error = screen.getByText('Sertakan {SEQ4} tepat satu kali.', { selector: '[role="alert"]' });
    expect(error).toBeInTheDocument();
    // The English source the panel used to hardcode must not survive beside it.
    expect(screen.queryByText(/Include \{SEQ4\} exactly once\./)).toBeNull();
  });
});
