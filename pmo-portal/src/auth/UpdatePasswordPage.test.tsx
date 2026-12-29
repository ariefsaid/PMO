import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import authEn from '../../public/locales/en/auth.json';
import authId from '../../public/locales/id/auth.json';

type Analytics = typeof import('@/src/lib/analytics');

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  updateUser: vi.fn(),
}));

const trackHelpers = vi.hoisted(() => ({
  trackAuthLoginSucceeded: vi.fn<Analytics['trackAuthLoginSucceeded']>(),
  trackAuthLoginFailed: vi.fn<Analytics['trackAuthLoginFailed']>(),
}));

const navigateSpy = vi.hoisted(() => vi.fn());
vi.mock('react-router', async (orig) => {
  const actual = await orig<typeof import('react-router')>();
  return { ...actual, useNavigate: () => navigateSpy };
});

vi.mock('@/src/lib/analytics', async importOriginal => ({
  ...await importOriginal<Analytics>(),
  trackAuthLoginSucceeded: trackHelpers.trackAuthLoginSucceeded,
  trackAuthLoginFailed: trackHelpers.trackAuthLoginFailed,
} satisfies Analytics));

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: auth.getSession,
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      signInWithPassword: vi.fn(),
      signInWithOtp: vi.fn(),
      updateUser: auth.updateUser,
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
    })),
  },
}));

import { AuthProvider } from './AuthProvider';
import UpdatePasswordPage from './UpdatePasswordPage';
import { recoverySession } from './recoverySession';

function renderPage() {
  return render(
    <AuthProvider>
      <MemoryRouter>
        <UpdatePasswordPage />
      </MemoryRouter>
    </AuthProvider>
  );
}

it('retains a verified recovery session when the lazy page mounts after URL cleanup', async () => {
  window.history.replaceState({}, '', '/update-password');
  const session = { access_token: 'recovery-token', user: { id: 'u1', user_metadata: {} } };
  recoverySession.record('PASSWORD_RECOVERY', session);
  auth.getSession.mockResolvedValue({ data: { session } });
  renderPage();
  expect(await screen.findByLabelText(/new password/i)).toBeVisible();
});

it('does not reuse recovery provenance for a different session', async () => {
  window.history.replaceState({}, '', '/update-password');
  recoverySession.record('PASSWORD_RECOVERY', { access_token: 'previous-token' });
  auth.getSession.mockResolvedValue({ data: { session: { access_token: 'other-token', user: { id: 'u2', user_metadata: {} } } } });
  renderPage();
  expect(await screen.findByText(/invalid or expired/i)).toBeVisible();
  expect(screen.queryByLabelText(/new password/i)).toBeNull();
});

beforeEach(() => {
  recoverySession.record('SIGNED_OUT', null);
  auth.getSession.mockReset();
  auth.getSession.mockResolvedValue({ data: { session: null } });
  auth.updateUser.mockReset();
  trackHelpers.trackAuthLoginSucceeded.mockReset();
  trackHelpers.trackAuthLoginFailed.mockReset();
  navigateSpy.mockReset();
});

describe('UpdatePasswordPage', () => {
  it('AC-AUTHF-010: an active recovery session renders new-password + confirm + Set new password', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc&refresh_token=xyz');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /set new password/i })).toBeInTheDocument();
    expect(screen.getByText('PMO Portal')).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('AC-AUTHF-011: mismatched passwords show an inline error and do NOT call updateUser', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    await userEvent.type(screen.getByLabelText(/new password/i), 'NewPass1!');
    await userEvent.type(screen.getByLabelText(/confirm password/i), 'NewPass2!');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));
    const confirmError = await screen.findByText(/passwords do not match/i);
    expect(confirmError).toBeInTheDocument();
    // #2090: the error takes its colour from the theme token, never from a fixed inline colour.
    expect(confirmError).toHaveClass('text-destructive-text');
    expect(confirmError).not.toHaveAttribute('style');
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it('AC-AUTHF-012: matching passwords call updateUser({ password, data: { invite_pending: false } }) and no PII is tracked', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    auth.updateUser.mockResolvedValueOnce({ error: null });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    await userEvent.type(screen.getByLabelText(/new password/i), 'BrandNewPass1!');
    await userEvent.type(screen.getByLabelText(/confirm password/i), 'BrandNewPass1!');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));
    await waitFor(() =>
      expect(auth.updateUser).toHaveBeenCalledWith({
        password: 'BrandNewPass1!',
        data: { invite_pending: false },
      })
    );
    expect(JSON.stringify(trackHelpers.trackAuthLoginSucceeded.mock.calls)).not.toContain(
      'BrandNewPass1!'
    );
  });

  it('AC-AUTHF-013: on updateUser success the router navigates to / (replace)', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    auth.updateUser.mockResolvedValueOnce({ error: null });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    await userEvent.type(screen.getByLabelText(/new password/i), 'BrandNewPass1!');
    await userEvent.type(screen.getByLabelText(/confirm password/i), 'BrandNewPass1!');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/', { replace: true }));
  });

  it('AC-AUTHF-014: a weak-password error renders an ErrorBanner and stays on /update-password', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    auth.updateUser.mockResolvedValueOnce({
      error: { message: 'Password should be at least 10 characters.' },
    });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    await userEvent.type(screen.getByLabelText(/new password/i), 'short1');
    await userEvent.type(screen.getByLabelText(/confirm password/i), 'short1');
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('AC-AUTHF-015: direct navigation (no params) renders the expired state, not the form', () => {
    window.history.replaceState({}, '', '/update-password');
    renderPage();
    expect(screen.getByText(/invalid or expired/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request a new link/i })).toHaveAttribute(
      'href',
      '/reset-password'
    );
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    // The 'Request a new link' control is a SINGLE <Link> — no <button> nested in an <a>
    // (invalid HTML; interactive-in-interactive; was producing two tab stops, same name).
    expect(screen.queryByRole('button', { name: /request a new link/i })).toBeNull();
    // Landmark: the page exposes a single <main> around the card content.
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByText('PMO Portal')).toBeInTheDocument();
    expect(screen.queryByLabelText(/new password/i)).toBeNull();
  });

  it('a signed-in session without recovery params or invite_pending does not open the form', async () => {
    window.history.replaceState({}, '', '/update-password');
    let resolveSession!: (value: { data: { session: { user: { id: string; user_metadata: Record<string, unknown> } } } }) => void;
    auth.getSession.mockReturnValue(new Promise((resolve) => { resolveSession = resolve; }));
    renderPage();
    await waitFor(() => expect(auth.getSession).toHaveBeenCalledTimes(2));
    await act(async () => {
      resolveSession({ data: { session: { user: { id: 'u1', user_metadata: {} } } } });
    });
    expect(screen.getByText(/invalid or expired/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/new password/i)).toBeNull();
    expect(screen.queryByLabelText(/confirm password/i)).toBeNull();
  });

  it('a signed-in person gets Back to the app at / from the expired view', async () => {
    window.history.replaceState({}, '', '/update-password');
    auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    renderPage();
    const backToApp = await screen.findByRole('link', { name: 'Back to the app' });
    expect(backToApp).toHaveAttribute('href', '/');
    expect(screen.queryByLabelText(/new password/i)).toBeNull();
  });

  it('a blank password submission says the password is missing and does not call updateUser', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    await userEvent.click(screen.getByRole('button', { name: /set new password/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a new password.');
    expect(screen.getByRole('alert')).not.toHaveTextContent(/passwords do not match/i);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  describe('a refused submit points at the field that is wrong (#2082)', () => {
    async function openForm() {
      window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
      auth.getSession.mockResolvedValue({
        data: { session: { user: { id: 'u1', user_metadata: {} } } },
      });
      renderPage();
      return {
        password: await screen.findByLabelText(/new password/i),
        confirm: screen.getByLabelText(/confirm password/i),
        submit: screen.getByRole('button', { name: /set new password/i }),
      };
    }

    it('empty: the message sits at the password field, which is focused, invalid and described by it', async () => {
      const { password, confirm, submit } = await openForm();
      expect(password).not.toHaveAttribute('aria-invalid');
      await userEvent.click(submit);

      expect(password).toHaveFocus();
      expect(password).toBeInvalid();
      expect(password).toHaveAccessibleDescription(/Enter a new password\./);
      expect(password).toHaveAccessibleDescription(/Use at least 10 characters/);
      expect(confirm).not.toHaveAttribute('aria-invalid');
      expect(confirm).not.toHaveAccessibleDescription();
      // On the page the message comes before the confirm field, not after it.
      expect(
        screen.getByRole('alert').compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('different: the confirm field is focused, invalid and described by the message', async () => {
      const { password, confirm, submit } = await openForm();
      await userEvent.type(password, 'BrandNewPass1!');
      await userEvent.type(confirm, 'DifferentPass1!');
      await userEvent.click(submit);

      expect(confirm).toHaveFocus();
      expect(confirm).toBeInvalid();
      expect(confirm).toHaveAccessibleDescription('The two passwords do not match.');
      expect(password).not.toHaveAttribute('aria-invalid');
      expect(auth.updateUser).not.toHaveBeenCalled();
    });

    it('too short: the refusal of the service focuses the password field and describes it', async () => {
      auth.updateUser.mockResolvedValue({
        error: { message: 'Password should be at least 10 characters.' },
      });
      const { password, confirm, submit } = await openForm();
      await userEvent.type(password, 'short1');
      await userEvent.type(confirm, 'short1');
      await userEvent.click(submit);

      await waitFor(() => expect(password).toHaveFocus());
      expect(password).toBeInvalid();
      expect(password).toHaveAccessibleDescription(/Choose a stronger password/);
      expect(confirm).not.toHaveAttribute('aria-invalid');

      // A second refusal moves the focus again.
      await userEvent.click(submit);
      await waitFor(() => expect(password).toHaveFocus());
      expect(auth.updateUser).toHaveBeenCalledTimes(2);
    });

    it('a failure that no field caused marks no field', async () => {
      auth.updateUser.mockResolvedValueOnce({ error: { message: 'Network down' } });
      const { password, confirm, submit } = await openForm();
      await userEvent.type(password, 'BrandNewPass1!');
      await userEvent.type(confirm, 'BrandNewPass1!');
      await userEvent.click(submit);

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(password).not.toHaveAttribute('aria-invalid');
      expect(confirm).not.toHaveAttribute('aria-invalid');
    });

    it('a corrected password clears the mark and is sent', async () => {
      auth.updateUser.mockResolvedValueOnce({ error: null });
      const { password, confirm, submit } = await openForm();
      await userEvent.click(submit);
      expect(password).toBeInvalid();
      await userEvent.type(password, 'BrandNewPass1!');
      await userEvent.type(confirm, 'BrandNewPass1!');
      await userEvent.click(submit);
      await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith('/', { replace: true }));
      expect(password).not.toHaveAttribute('aria-invalid');
      expect(screen.queryByRole('alert')).toBeNull();
    });
  });

  it('a rejected recovery-session read settles on the existing expired view', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession
      .mockRejectedValueOnce(new Error('page recovery session read failed'))
      .mockResolvedValueOnce({ data: { session: null } });
    renderPage();
    await waitFor(() => expect(auth.getSession).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/invalid or expired/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Set your password' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request a new link/i })).toHaveAttribute(
      'href',
      '/reset-password',
    );
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
    expect(screen.queryByText(/verifying your link/i)).toBeNull();
    expect(screen.queryByLabelText(/new password/i)).toBeNull();
  });

  it('the verifying view has one main landmark and one page heading', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Verifying your link' })).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('AC-AUTHF-015: params + no session (invalid/expired token) renders the expired state', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=stale');
    auth.getSession.mockResolvedValueOnce({ data: { session: null } });
    renderPage();
    await waitFor(() => expect(screen.getByText(/invalid or expired/i)).toBeInTheDocument());
    expect(screen.queryByLabelText(/new password/i)).toBeNull();
  });

  it('AC-AUTHF-034: an invite_pending session with NO recovery params renders the set-password form, not the expired state', async () => {
    // RequireInviteAccepted redirects a signed-in invite_pending user to /update-password via
    // <Navigate>, which carries no recovery URL params. The page must still recognize the
    // already-established session (user_metadata.invite_pending === true) and render the form.
    window.history.replaceState({}, '', '/update-password');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: { invite_pending: true } } } },
    });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    expect(screen.getByLabelText(/confirm password/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /set new password/i })).toBeInTheDocument();
    expect(screen.queryByText(/invalid or expired/i)).toBeNull();
  });

  it('AC-AUTHF-017: after a recovery session establishes, the URL is the clean /update-password path', async () => {
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc&refresh_token=xyz');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    renderPage();
    await waitFor(() => expect(screen.getByLabelText(/new password/i)).toBeVisible());
    // FR-AUTHF-027: history.replaceState stripped the params (supabase-js does not).
    expect(window.location.pathname).toBe('/update-password');
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('');
  });
});

describe('C4: the password-setting flow reads in Indonesian', () => {
  async function renderLocalized() {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: 'id',
      fallbackLng: false,
      defaultNS: 'auth',
      resources: { en: { auth: authEn }, id: { auth: authId } },
    });
    window.history.replaceState({}, '', '/update-password?type=recovery&token=abc');
    auth.getSession.mockResolvedValueOnce({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    return render(
      <I18nextProvider i18n={i18n}>
        <AuthProvider>
          <MemoryRouter>
            <UpdatePasswordPage />
          </MemoryRouter>
        </AuthProvider>
      </I18nextProvider>,
    );
  }

  async function renderLocalizedSignedInExpired() {
    const i18n = i18next.createInstance();
    await i18n.init({
      lng: 'id',
      fallbackLng: false,
      defaultNS: 'auth',
      resources: { en: { auth: authEn }, id: { auth: authId } },
    });
    window.history.replaceState({}, '', '/update-password');
    auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'u1', user_metadata: {} } } },
    });
    return render(
      <I18nextProvider i18n={i18n}>
        <AuthProvider>
          <MemoryRouter>
            <UpdatePasswordPage />
          </MemoryRouter>
        </AuthProvider>
      </I18nextProvider>,
    );
  }

  it('the form, its labels and its mismatch message come from the auth catalogue', async () => {
    const user = userEvent.setup();
    await renderLocalized();
    expect(await screen.findByRole('heading', { level: 1, name: 'Atur kata sandi baru' })).toBeInTheDocument();
    const password = screen.getByLabelText('Kata sandi baru');
    const confirm = screen.getByLabelText('Ulangi kata sandi');
    expect(screen.getByRole('button', { name: 'Simpan kata sandi baru' })).toBeInTheDocument();
    await user.type(password, 'BrandNewPass1!');
    await user.type(confirm, 'DifferentPass1!');
    await user.click(screen.getByRole('button', { name: 'Simpan kata sandi baru' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Kedua kata sandi tidak sama.');
  });

  it('a weak-password service message is re-worded, not printed verbatim', async () => {
    const user = userEvent.setup();
    auth.updateUser.mockResolvedValueOnce({ error: { message: 'Password should be at least 10 characters.' } });
    await renderLocalized();
    await user.type(await screen.findByLabelText('Kata sandi baru'), 'short1');
    await user.type(screen.getByLabelText('Ulangi kata sandi'), 'short1');
    await user.click(screen.getByRole('button', { name: 'Simpan kata sandi baru' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Pilih kata sandi yang lebih kuat.');
    expect(alert.textContent ?? '').not.toMatch(/at least 10 characters/);
  });

  it('the missing-password message and signed-in return link read in Indonesian', async () => {
    await renderLocalizedSignedInExpired();
    const backToApp = await screen.findByRole('link', { name: 'Kembali ke aplikasi' });
    expect(backToApp).toHaveAttribute('href', '/');
    expect(screen.queryByRole('link', { name: 'Back to the app' })).toBeNull();
    expect(screen.queryByLabelText(/kata sandi baru/i)).toBeNull();
  });

  it('a blank password submission names the missing password in Indonesian', async () => {
    await renderLocalized();
    await userEvent.click(await screen.findByRole('button', { name: 'Simpan kata sandi baru' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Masukkan kata sandi baru.');
    expect(screen.getByRole('alert')).not.toHaveTextContent(/kata sandi tidak sama/i);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });
});
