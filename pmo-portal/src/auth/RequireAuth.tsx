import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from './useAuth';
import { Button } from '../components/ui/Button';
import { Card, CardPad } from '../components/ui/Card';
import { ListState } from '../components/ui/ListState';
import { Icon } from '../components/ui/icons';
import { returnToState } from './returnTo';
import { loadingCopy } from '@/src/lib/i18n/loading';
import { useOrgDefaultsReady } from '@/src/hooks/useResolvedLocale';

// -----------------------------------------------------------------------
// RequireAuth — DESIGN.md token-pure reskin (IA-3 / RIS identity)
// No gray-* / dark: / primary-NNN utilities.
// Loading → page-shaped skeleton on tinted ground (never a bare spinner).
// profileErrorKind='load_error' → tinted destructive banner with retry and Sign out.
// profileErrorKind='not_provisioned' → calm "not set up yet" card + Sign out
// (Retry can't help — there's no profiles row for a Retry to find). AC-MSAUTH-010/011.
// -----------------------------------------------------------------------

/** Full-page loading state — the shape of an app page while the session resolves. */
const AuthLoading: React.FC = () => (
  <div
    data-first-content="pending" // the page timer (useRouteFirstData) counts this wait as part of the open
    className="min-h-[100dvh] bg-secondary/35"
  >
    <ListState
      variant="loading"
      shape="detail"
      rows={4}
      loadingLabel={loadingCopy().auth}
      loadingRole="status"
      loadingAriaLabel={loadingCopy().auth}
      className="mx-auto w-full max-w-3xl px-4 py-10"
    />
  </div>
);

const SignOutButton: React.FC<{ className?: string }> = ({ className }) => {
  const { signOut } = useAuth();
  const { t } = useTranslation();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      onClick={() => void signOut()}
    >
      {t('shell.contextBar.signOut', 'Sign out')}
    </Button>
  );
};

/**
 * Full-page profile error — retry the failed profile read through the shared auth context.
 *
 * The body is FIXED recovery copy, never the raw read error: `TypeError: Failed to fetch` told a
 * user nothing they could act on, and it leaked the failure's English internals into both locales.
 * The technical message is logged where the read fails (`AuthProvider`), not rendered.
 * Keep this composition local: ListState's error variant does not expose a busy retry and second action.
 */
const ProfileErrorPage: React.FC<{ onRetry: () => void; retrying: boolean }> = ({ onRetry, retrying }) => {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-secondary/35 px-4">
      <div
        role="alert"
        aria-live="assertive"
        className="w-full max-w-sm rounded-lg border border-border bg-card p-6"
      >
        <div className="flex items-start gap-3">
          <Icon name="alert" className="size-5 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <h1 className="text-page font-semibold text-foreground">
              {t('auth:profileLoadError.title', 'Your profile could not be loaded.')}
            </h1>
            <p className="mt-px text-control text-muted-foreground">
              {t('auth:profileLoadError.body', 'Check your connection and try again.')}
            </p>
          </div>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button type="button" variant="primary" size="sm" loading={retrying} onClick={onRetry}>
            <Icon name="refresh" />
            {t('ui.listState.retry', 'Retry')}
          </Button>
          <SignOutButton />
        </div>
      </div>
    </main>
  );
};

/** Full-page not-provisioned state — the session is valid but no profiles row exists yet. */
const NotProvisionedPage: React.FC = () => {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-secondary/35 px-4">
      <div className="w-full max-w-sm">
        <Card>
          <CardPad className="space-y-3">
            <h1 className="text-page font-semibold text-foreground">
              {t('auth:notProvisioned.title', 'Account not set up')}
            </h1>
            <p className="text-control text-muted-foreground">
              {t('auth:notProvisioned.body', "You're signed in. Ask your administrator to invite you to this workspace, then sign in again.")}
            </p>
            <SignOutButton className="mt-1" />
          </CardPad>
        </Card>
      </div>
    </main>
  );
};

export const RequireAuth: React.FC = () => {
  const { session, loading, profileError, profileErrorKind, refreshCurrentUser } = useAuth();
  const location = useLocation();
  const orgDefaultsReady = useOrgDefaultsReady();
  const [retrying, setRetrying] = useState(false);
  const retryInFlightRef = useRef(false);

  const retryProfile = async () => {
    if (retryInFlightRef.current) return;
    retryInFlightRef.current = true;
    setRetrying(true);
    try {
      await refreshCurrentUser();
    } finally {
      retryInFlightRef.current = false;
      setRetrying(false);
    }
  };

  if (loading) return <AuthLoading />;
  // AC-CLI-012: carry the page being visited so sign-in can return to it (router state, not URL).
  if (!session) return <Navigate to="/login" replace state={returnToState(location)} />;
  if (profileErrorKind === 'not_provisioned') return <NotProvisionedPage />;
  if (profileError) return <ProfileErrorPage onRetry={() => { void retryProfile(); }} retrying={retrying} />;

  // The organisation's timezone decides every default day: wait for it rather than mount forms on the UTC day (#2914).
  if (!orgDefaultsReady) return <AuthLoading />;
  return <Outlet />;
};
