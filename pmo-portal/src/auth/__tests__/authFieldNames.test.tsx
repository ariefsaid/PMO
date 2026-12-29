import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const getSession = vi.hoisted(() => vi.fn());

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }),
    })),
  },
}));

import { AuthProvider } from '../AuthProvider';
import LoginPage from '../LoginPage';
import ResetPasswordPage from '../ResetPasswordPage';
import UpdatePasswordPage from '../UpdatePasswordPage';

function renderAt(path: string, page: React.ReactElement, session: unknown = null) {
  window.history.replaceState({}, '', path);
  getSession.mockResolvedValue({ data: { session } });
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </AuthProvider>,
  );
}

afterEach(() => window.history.replaceState({}, '', '/'));

// A password manager finds a field by its name and its autocomplete value (#2082).
describe('auth fields carry the name and autocomplete a password manager expects', () => {
  it('sign-in', async () => {
    renderAt('/login', <LoginPage />);
    const email = await screen.findByLabelText('Email');
    expect(email).toHaveAttribute('name', 'email');
    expect(email).toHaveAttribute('autocomplete', 'email');
    const password = screen.getByLabelText('Password');
    expect(password).toHaveAttribute('name', 'password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
  });

  it('forgotten password', async () => {
    renderAt('/reset-password', <ResetPasswordPage />);
    const email = await screen.findByLabelText('Email');
    expect(email).toHaveAttribute('name', 'email');
    expect(email).toHaveAttribute('autocomplete', 'email');
  });

  it('new password', async () => {
    renderAt('/update-password?type=recovery&token=abc', <UpdatePasswordPage />, {
      user: { id: 'u1', user_metadata: {} },
    });
    const password = await screen.findByLabelText('New password');
    expect(password).toHaveAttribute('name', 'new-password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    const confirm = screen.getByLabelText('Confirm password');
    expect(confirm).toHaveAttribute('name', 'confirm-password');
    expect(confirm).toHaveAttribute('autocomplete', 'new-password');
  });
});
