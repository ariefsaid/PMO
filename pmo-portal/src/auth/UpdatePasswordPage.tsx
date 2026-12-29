import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/src/lib/supabase/client';
import { useAuth } from './useAuth';
import { recoverySession } from './recoverySession';
import { useServiceMessageText } from './useServiceMessageText';
import { Button } from '../components/ui/Button';
import { buttonClasses } from '../components/ui/buttonClasses';
import { Card, CardPad } from '../components/ui/Card';
import { ListState } from '../components/ui/ListState';
import { AuthHeader, ErrorBanner, AuthInput } from './authFormPrimitives';
import { trackAuthLoginSucceeded, trackAuthLoginFailed } from '../lib/analytics';
import type { AuthFailureReason, AuthMethod } from '../lib/analytics';

// -----------------------------------------------------------------------
// UpdatePasswordPage — /update-password (FR-AUTHF-002/020..027/035). Public
// route, outside <RequireAuth>. Serves BOTH the password-reset "set" step
// and the invite-acceptance "set first password" step (D-AUTHF-4) — both
// end in supabase.auth.updateUser({ password }).
//
// The singleton retains verified recovery provenance while this route loads.
// URL-bearing navigation and invite sessions also activate the existing form.
// -----------------------------------------------------------------------

const RECOVERY_PARAMS = [
  'type',
  'token',
  'refresh_token',
  'access_token',
  'code',
  'error',
  'error_code',
  'error_description',
];

const BANNER_ID = 'update-password-err';

const classifyUpdateError = (message: string): AuthFailureReason => {
  const m = message.toLowerCase();
  if (m.includes('weak') || m.includes('at least') || m.includes('password should')) {
    return 'weak_password';
  }
  if (m.includes('expired') || m.includes('token') || m.includes('invalid')) {
    return 'expired_token';
  }
  return 'auth_error';
};

const TranslatedUpdateError: React.FC<{ message: string; fallback: string }> = ({ message, fallback }) => {
  const serviceText = useServiceMessageText();
  return <ErrorBanner id={BANNER_ID} message={serviceText(message, fallback)} />;
};

const FieldMessage: React.FC<{ id: string; message: string }> = ({ id, message }) => (
  <span
    id={id}
    role="alert"
    className="mt-1.5 flex items-center gap-1.5 text-control font-medium"
    style={{ color: 'hsl(0 72% 45%)' }}
  >
    {message}
  </span>
);

const UpdatePasswordPage: React.FC = () => {
  const { t: translated, ready } = useTranslation('auth', { useSuspense: false });
  const t = (key: string, fallback: string) => ready ? translated(key, fallback) : fallback;
  const navigate = useNavigate();
  const { session, updatePassword } = useAuth();

  // FR-AUTHF-020/021/027 + M-4: AuthProvider discards the event type, so detection is in-page.
  const hasRecoveryParams = useMemo(() => {
    const u = new URL(window.location.href);
    return (
      RECOVERY_PARAMS.some((k) => u.searchParams.has(k)) ||
      RECOVERY_PARAMS.some((k) => u.hash.includes(`${k}=`))
    );
  }, []);
  const [phase, setPhase] = useState<'verifying' | 'active' | 'expired'>(
    hasRecoveryParams ? 'verifying' : 'expired'
  );

  useEffect(() => {
    let settled = false;
    const activate = () => {
      if (settled) return;
      settled = true;
      setPhase('active');
      window.history.replaceState({}, '', '/update-password'); // FR-AUTHF-027
    };
    // RequireInviteAccepted redirects an already-signed-in invite_pending user to /update-password
    // via <Navigate>, which carries no recovery URL params. That session is still a valid trigger
    // for the set-password form. A recovery event captured before this lazy page mounted
    // is accepted only for the same session, even after Supabase has cleaned the URL.
    const checkSession = ({ session }: { session: { access_token?: string; user?: { user_metadata?: Record<string, unknown> } } | null }) => {
      if (session?.user?.user_metadata?.invite_pending === true || recoverySession.matches(session)) {
        activate();
        return true;
      }
      return false;
    };
    if (!hasRecoveryParams) {
      void supabase.auth.getSession().then(({ data }) => {
        if (!checkSession(data) && !settled) {
          settled = true;
          setPhase('expired');
        }
      }).catch(() => {
        if (!settled) {
          settled = true;
          setPhase('expired');
        }
      });
      return;
    }
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY' && s) activate();
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) activate();
      else if (!settled) {
        settled = true;
        setPhase('expired');
      }
    }).catch(() => {
      if (!settled) {
        settled = true;
        setPhase('expired');
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [hasRecoveryParams]);

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  // The field a refused submit points at. `message` is absent when the banner carries the text.
  const [invalid, setInvalid] = useState<{ field: 'password' | 'confirm'; message?: string } | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // An effect, not the submit handler: the fields are disabled, so not focusable, until the refusal renders.
  useEffect(() => {
    if (invalid) (invalid.field === 'password' ? passwordRef : confirmRef).current?.focus();
  }, [invalid]);

  const wasInvite = session?.user?.user_metadata?.invite_pending === true;
  const method: AuthMethod = wasInvite ? 'invite_accept' : 'password_reset';

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirm || !password) {
      setInvalid(
        password
          ? { field: 'confirm', message: t('update.mismatch', 'The two passwords do not match.') }
          : { field: 'password', message: t('update.required', 'Enter a new password.') },
      ); // FR-AUTHF-022
      return;
    }
    setInvalid(null);
    setBusy(true);
    const { error } = await updatePassword(password); // FR-AUTHF-035: clears invite_pending in the same call
    setBusy(false);
    if (error) {
      const reason = classifyUpdateError(error);
      trackAuthLoginFailed(method, reason); // FR-AUTHF-025
      setError(error);
      if (reason === 'weak_password') setInvalid({ field: 'password' });
      return;
    }
    trackAuthLoginSucceeded(method); // FR-AUTHF-061
    navigate('/', { replace: true }); // FR-AUTHF-024
  };

  const passwordInvalid = invalid?.field === 'password';
  const confirmInvalid = invalid?.field === 'confirm';

  if (phase === 'expired') {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-secondary/35 px-4 py-8">
        <div className="w-full max-w-sm">
          <AuthHeader className="mb-4" />
          <div className="mb-6 text-center">
            <h1 className="text-page font-bold tracking-[-0.02em] text-foreground">
              {t('update.inviteTitle', 'Set your password')}
            </h1>
          </div>
          <Card>
            <CardPad className="space-y-4">
              <ErrorBanner message={t('update.expired', 'This link is invalid or expired.')} />
              {/* Single <Link> styled as the primary button — NOT a <button> nested in an <a>
                  (invalid HTML; interactive-in-interactive; two tab stops, same name). */}
              <Link to="/reset-password" className={buttonClasses('primary', 'default', 'w-full')}>
                {t('update.requestNew', 'Request a new link')}
              </Link>
              <Link
                to={session ? '/' : '/login'}
                className="touch-target flex min-h-[var(--control-height)] items-center justify-center text-control font-semibold text-primary-text hover:underline"
              >
                {session
                  ? t('update.backToApp', 'Back to the app')
                  : t('update.back', 'Back to sign in')}
              </Link>
            </CardPad>
          </Card>
        </div>
      </main>
    );
  }

  if (phase === 'verifying') {
    return (
      <main className="min-h-[100dvh] bg-secondary/35 px-4 py-8">
        <div className="mx-auto w-full max-w-sm">
          <AuthHeader className="mb-4" />
          <h1 className="mb-5 text-center text-page font-bold tracking-[-0.02em] text-foreground">
            {t('update.verifyingHeading', 'Verifying your link')}
          </h1>
          <ListState
            variant="loading"
            shape="detail"
            rows={3}
            loadingLabel={t('update.verifying', 'Verifying your link…')}
            loadingRole="status"
            loadingAriaLabel={t('update.verifying', 'Verifying your link…')}
            className="mx-auto w-full px-4 py-10"
          />
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-secondary/35 px-4 py-8">
      <div className="w-full max-w-sm">
        <AuthHeader className="mb-4" />
        <div className="mb-6 text-center">
          <h1 className="text-page font-bold tracking-[-0.02em] text-foreground">
            {wasInvite ? t('update.inviteTitle', 'Set your password') : t('update.resetTitle', 'Set a new password')}
          </h1>
        </div>
        <Card>
          <CardPad className="space-y-4">
            {error && (
              <React.Suspense fallback={<ErrorBanner id={BANNER_ID} message={t('update.failed', 'The password was not changed. Try again.')} />}>
                <TranslatedUpdateError
                  message={error}
                  fallback={t('update.failed', 'The password was not changed. Try again.')}
                />
              </React.Suspense>
            )}
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <div>
                <AuthInput
                  id="new-password"
                  inputRef={passwordRef}
                  invalid={passwordInvalid}
                  errorId={
                    passwordInvalid
                      ? `${invalid.message ? 'new-password-err' : BANNER_ID} new-password-requirements`
                      : 'new-password-requirements'
                  }
                  label={t('update.newPassword', 'New password')}
                  type="password"
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={setPassword}
                  disabled={busy}
                />
                {passwordInvalid && invalid.message && <FieldMessage id="new-password-err" message={invalid.message} />}
              </div>
              <p id="new-password-requirements" className="text-control text-muted-foreground">{t('update.requirements', 'Use at least 10 characters with uppercase and lowercase letters and a number.')}</p>
              <div>
                <AuthInput
                  id="confirm-password"
                  inputRef={confirmRef}
                  invalid={confirmInvalid}
                  label={t('update.confirmPassword', 'Confirm password')}
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirm}
                  onChange={setConfirm}
                  disabled={busy}
                  errorId={confirmInvalid ? 'confirm-err' : undefined}
                />
                {confirmInvalid && invalid.message && <FieldMessage id="confirm-err" message={invalid.message} />}
              </div>
              <Button type="submit" variant="primary" loading={busy} disabled={busy} className="w-full">
                {t('update.submit', 'Set new password')}
              </Button>
            </form>
          </CardPad>
        </Card>
      </div>
    </main>
  );
};

export default UpdatePasswordPage;
