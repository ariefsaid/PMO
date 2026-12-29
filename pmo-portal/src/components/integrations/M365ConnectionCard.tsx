import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Card } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { useFeature } from '@/src/auth/useFeature';
import { formatDay } from '@/src/lib/format';
import {
  initiateM365Connect,
  keepsFolderPermission,
  disconnectM365,
  getM365ConnectionStatus,
  type ConnectionStatus,
} from '@/src/lib/m365/connectClient';
import { knownM365ErrorReason, M365_STATUS_UNKNOWN_ENGLISH } from '@/src/lib/m365/errorCopy';

/**
 * M365ConnectionCard — the PERSONAL connect surface for the Microsoft 365 integration.
 * Connection-model amendment (2026-07-30, ADR-0063 §3 / spec m365-operator-client-separation): any
 * ACTIVE MEMBER of an entitled org may connect their own Microsoft account and browse through it
 * (FR-M365SEP-011/016), irrespective of PMO role — what a caller sees is bounded by their own
 * Microsoft permissions, which Microsoft enforces. The card's only FE gate is the entitlement; the
 * edge fn's data-access gate (`authorizeMemberEntitled`) is the enforcement authority (ADR-0016 —
 * FE authz is UX-only). The Entra app registration still lives in the VENDOR tenant (ADR-0064).
 *
 * Phase-1 wiring (FR-M365-101 / FR-M365-150; ADR-0060). The card drives the live token-custody
 * edge function:
 *   - Connect → POST `initiate_connect` → top-level redirect to Microsoft's authorize URL (the
 *     consent page MUST be user-visible — not a fetch). Microsoft → edge fn callback → 302 back to
 *     `/integrations?m365_connected=true` (success), `?m365_org_approved=true` (organisation
 *     approval), or `?m365_error=<msg>` (failure).
 *   - On mount (fresh page load, no callback param) the card POSTs `connection_status` and renders
 *     the REAL state — Connected / Needs reconnect (stale) / Revoked / Not connected (AC-M365-022).
 *     A failed status fetch renders an honest UNKNOWN state — NEVER a false "Connected" (AC-M365-023).
 *   - Disconnect opens a destructive `ConfirmDialog`, then POSTs `disconnect` (best-effort Microsoft
 *     revoke + local delete + audit, all server-side). A successful disconnect closes the dialog and
 *     returns the card to not connected; a FAILED disconnect KEEPS the last confirmed connected
 *     state and the dialog open, shows a localized recovery alert inside the dialog (originating-
 *     dialog error rule, DESIGN.md), and leaves the confirm action available to retry.
 *
 * Source-of-truth split: the callback query-param (?m365_connected=true | ?m365_org_approved=true |
 * ?m365_error=<msg>) is the
 * immediate post-redirect signal (shown first, for the redirect-return UX, and the URL is cleaned);
 * the fetched status is the source of truth ON LOAD (a fresh page load with no param). When a
 * callback param drove the immediate state, the status fetch is SKIPPED for that mount — the
 * redirect is already a server-side signal (the callback endpoint set the param after storing the
 * row); the next page load will fetch.
 *
 * The FE gate is the entitlement alone (`useFeature('m365_integration')`) — AC-M365SEP-016. PMO
 * role is no longer a gate (FR-M365SEP-011). ADR-0016 (FE authz is UX-only): RLS + the edge fn's
 * data-access gate (`authorizeMemberEntitled`) are the enforcement authority. The FE may be
 * stricter; never looser. The status fetch is guarded by the entitlement gate and never fires
 * when the card is hidden.
 *
 * NFR-M365-101/108 (binding — no secret leakage): the edge fn returns only `{ authorizeUrl, state }`
 * / `{ success }` / `{ connected, status, connected_at, last_refresh_at, scopes }`. The `state` is a
 * server-bound CSRF token (not secret) and is NOT rendered; the card navigates to `authorizeUrl`
 * only. Error responses are mapped by their stable M365ErrorCode to reviewed human copy in
 * `connectClient` — a raw server message, oid, or token never reaches the DOM (AC-M365-021).
 */
type Phase =
  // lifecycle / status states
  | 'loading' // initial status fetch in progress (no callback param)
  | 'idle' // known not-connected (status absent)
  | 'connected' // known active connection
  | 'org-approved' // the organisation approved the app; this user still needs to connect personally
  | 'reconnect' // known stale — needs reconnect
  | 'revoked' // known revoked
  | 'unknown' // status fetch failed — truth not confirmable (NEVER a false "Connected")
  // action states
  | 'connecting' // initiate_connect in flight
  | 'disconnecting' // disconnect in flight
  | 'error'; // action error banner (initiate failed, etc.)

/** Where a failure surfaced — decides the context-appropriate fallback when no stable code is known. */
type ErrorOrigin = 'status' | 'callback' | 'connect';

/** The reviewed error the card presents: only the stable code + origin are retained; the rendered
 *  copy is DERIVED on each render (via the current locale) so an in-place locale change also
 *  updates a visible error (FR-M365LOC-003). Never store a raw message to render. */
interface CardError {
  code?: string;
  origin: ErrorOrigin;
}

/** Read a structural string `code` off an unknown thrown value (mirrors `appError.readCode`). */
function readErrorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * The full localized sentence the card renders for a stored `code` at a given `origin`, derived at
 * render time so a locale change updates a visible error without re-running the action.
 *   - known code → that code's reviewed message;
 *   - unknown/absent code → `statusFallback` for a status fetch, `generic` for callback/connect;
 *   - disconnect context → the recovery outcome (`disconnectFailure`) + a known code's reason when one
 *     exists, so the user sees the outcome and the available action even when the response is ambiguous.
 */
function localizedError(t: TFunction, code: string | undefined, origin: ErrorOrigin | 'disconnect'): string {
  if (origin === 'disconnect') {
    // The dialog headline already states the outcome (still connected) — this is the BODY only:
    // the reviewed reason (when known) followed by the retry/cancel guidance, stated once (never
    // the old back-to-back "You can retry or cancel. … Please try again." double guidance).
    const guidance = t('integrations.personalM365.errors.disconnectFailureGuidance', 'You can retry or cancel.');
    const reason = knownM365ErrorReason(t, code);
    return reason ? `${reason} ${guidance}` : guidance;
  }
  if (origin === 'status') {
    return (
      knownM365ErrorReason(t, code) ??
      t('integrations.personalM365.errors.statusFallback', M365_STATUS_UNKNOWN_ENGLISH)
    );
  }
  return (
    knownM365ErrorReason(t, code) ??
    t('integrations.personalM365.errors.generic', 'Microsoft 365 could not be connected. Please try again.')
  );
}

/**
 * The persisted localized recovery alert inside the destructive disconnect dialog. Mounts only
 * after a disconnect failure; moves focus to itself (originating-dialog error rule) so the user's
 * next Tab/action starts on the error, and stays focusable (tabIndex={-1}) for AT navigation. Copy
 * is derived by the parent each render, so a locale change re-renders it in the new language.
 *
 * Reuses the EntityFormModal mutation-failure recipe verbatim (DESIGN.md Modal dialog rule 3):
 * `border-destructive/30` + `bg-destructive/[0.07]` tint surface, an `alert` icon in
 * `text-destructive`, a headline in `text-destructive-text` (WCAG AA on the tint — `text-destructive`
 * itself fails AA on this surface) and body copy in `text-muted-foreground`.
 */
function DisconnectErrorAlert({ headline, body }: { headline: string; body: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="mt-3 flex gap-2.5 rounded-md border border-destructive/30 bg-destructive/[0.07] px-3.5 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon name="alert" className="mt-px size-[17px] shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0">
        <div className="text-control font-semibold text-destructive-text">{headline}</div>
        <p className="text-control text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

export interface M365ConnectionCardProps {
  showUnavailable?: boolean;
  /** Inside a settings section that is already a card: no border, ring or padding of its own. */
  bare?: boolean;
}

const BARE_CARD = 'mb-0 border-0 bg-transparent p-0 shadow-none ring-0';

export const M365ConnectionCard: React.FC<M365ConnectionCardProps> = ({ showUnavailable = false, bare = false }) => {
  const entitled = useFeature('m365_integration');
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const [phase, setPhase] = useState<Phase>('loading');
  const [errorState, setErrorState] = useState<CardError | null>(null);
  const [connectedAt, setConnectedAt] = useState<string | null>(null);
  // RF-8: whether the live connection already holds the folder permission; a reconnect keeps it.
  const keepFoldersRef = useRef(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Disconnect-failure recovery, shown in the originating dialog. Only the stable code is retained;
  // copy is derived during render so a locale change updates it in place (FR-M365LOC-003).
  const [disconnectError, setDisconnectError] = useState<{ code?: string } | null>(null);

  // The in-flight guard for Connect. The Button's `loading` prop disables it on re-render, but a
  // second synchronous click can land before React flushes — this ref is the hard gate (AC-M365-016).
  const initiatingRef = useRef(false);

  // Focus target for the Connect button, and a one-shot flag set right before a SUCCESSFUL
  // disconnect returns the card to idle. Without this, focus drops to <body>: the ConfirmDialog
  // restores focus to its trigger (the Disconnect button) on close, but that trigger has just
  // unmounted (the card is no longer connected), so the restore is a silent no-op. The effect below
  // runs after ConfirmDialog's own close effect (parent effects fire after child effects in the same
  // commit) and claims focus for Connect once it is back in the DOM (AC-M365LOC-005).
  const connectButtonRef = useRef<HTMLButtonElement>(null);
  const focusConnectOnIdleRef = useRef(false);
  // True when a callback query-param drove this mount's initial phase (the redirect is the signal
  // for this session). Suppresses the status fetch on that mount (next load will fetch).
  const optimisticFromCallback = useRef(false);
  // Ensures the status fetch fires at most once per mount (entitlement may load async, so the effect
  // depends on [entitled] — this ref prevents a double-fetch if it toggles).
  const statusFetchedRef = useRef(false);
  const [statusFetchAttempt, setStatusFetchAttempt] = useState(0);

  // One-shot: consume the callback return (?m365_connected=true | ?m365_org_approved=true |
  // ?m365_error=<msg>) and clean the
  // param so a refresh doesn't re-trigger the banner. Runs once on mount — intentionally NOT
  // reactive to searchParams (a param arriving mid-session would re-fire a stale banner).
  useEffect(() => {
    const connected = searchParams.get('m365_connected');
    const orgApproved = searchParams.get('m365_org_approved');
    const m365Error = searchParams.get('m365_error');
    const m365ErrorCode = searchParams.get('m365_error_code');
    if (connected === 'true') {
      setPhase('connected');
      setErrorState(null);
      optimisticFromCallback.current = true;
    } else if (orgApproved === 'true') {
      setPhase('org-approved');
      setErrorState(null);
      optimisticFromCallback.current = true;
    } else if (m365Error || m365ErrorCode) {
      setPhase('error');
      // Always use the reviewed FE taxonomy. The callback's message is untrusted transport data
      // and must never reach the DOM, even for legacy redirects without a stable error code. Keep
      // only the stable code + origin; derive the localized text during render.
      setErrorState({ code: m365ErrorCode?.trim() || undefined, origin: 'callback' });
      optimisticFromCallback.current = true;
    }
    if (connected === 'true' || orgApproved === 'true' || m365Error || m365ErrorCode) {
      const next = new URLSearchParams(searchParams);
      next.delete('m365_connected');
      next.delete('m365_org_approved');
      next.delete('m365_error');
      next.delete('m365_error_code');
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the callback parameters once on mount, then removes them from the address
  }, []);

  // One-shot status fetch — the source of truth on a fresh page load (AC-M365-022). Skipped when a
  // callback param already drove this mount's state (the redirect is the signal) or when the gate
  // is closed (the card is hidden — no fetch). A failed fetch → 'unknown' (AC-M365-023: NEVER a
  // false "Connected"). Re-runs if the gate opens later (async entitlement) but fires at most once.
  useEffect(() => {
    if (statusFetchedRef.current) return;
    if (optimisticFromCallback.current) return;
    if (!entitled) return;
    statusFetchedRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const status = await getM365ConnectionStatus();
        if (cancelled) return;
        applyStatus(status);
      } catch (err) {
        if (cancelled) return;
        // Honest unknown — a failed status fetch must NOT render a false "Connected" (AC-M365-023).
        setPhase('unknown');
        setErrorState({ code: readErrorCode(err), origin: 'status' });
        setConnectedAt(null);
      }
    })();
    return () => {
      cancelled = true;
      // Release the once-only guard on cleanup. `statusFetchedRef` survives a StrictMode
      // unmount/remount (React reuses the same instance and its refs), so WITHOUT this the
      // sequence is: mount 1 sets the ref and starts the fetch → cleanup sets cancelled →
      // mount 2 sees the ref and returns early, never fetching → fetch 1 resolves into
      // `if (cancelled) return`. Both guards fire, applyStatus never runs, and the card is
      // pinned on 'loading' forever. Observed live 2026-07-24 against prod Supabase: the edge
      // fn answered 200 every time while the card showed "Checking…" indefinitely.
      // Releasing it here costs at most one extra status GET on a genuine remount, and is what
      // lets the remounted effect fetch the state it needs.
      statusFetchedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- statusFetchedRef allows one fetch per attempt, and applyStatus is read in the render where entitled or the attempt changes
  }, [entitled, statusFetchAttempt]);

  const applyStatus = useCallback((status: ConnectionStatus) => {
    keepFoldersRef.current = status.connected && keepsFolderPermission(status);
    if (!status.connected) {
      setPhase('idle');
      setErrorState(null);
      setConnectedAt(null);
      return;
    }
    setConnectedAt(status.connected_at ?? null);
    switch (status.status) {
      case 'active':
        setPhase('connected');
        setErrorState(null);
        break;
      case 'stale':
        setPhase('reconnect');
        setErrorState(null);
        break;
      case 'revoked':
        setPhase('revoked');
        setErrorState(null);
        break;
      default:
        // connected:true with an unrecognized/null status — the row exists, so surface connected
        // (the most common status); the backend never produces this today (connected:true ⇒ a
        // non-null active/stale/revoked status), but we do not invent a worse state.
        setPhase('connected');
        setErrorState(null);
        break;
    }
  }, []);

  const onConnect = useCallback(async () => {
    if (initiatingRef.current) return; // in-flight guard — no double initiate (AC-M365-016)
    initiatingRef.current = true;
    setPhase('connecting');
    setErrorState(null);
    try {
      const { authorizeUrl } = await initiateM365Connect(keepFoldersRef.current ? { folders: true } : {});
      // Top-level redirect — Microsoft's consent page must be user-visible (FR-M365-101).
      window.location.assign(authorizeUrl);
      // Leave initiatingRef set: the browser is navigating away; a stray second click stays a no-op.
    } catch (err) {
      initiatingRef.current = false; // allow a retry after the failure surfaces
      setPhase('error');
      setErrorState({ code: readErrorCode(err), origin: 'connect' });
    }
  }, []);

  const onDisconnectConfirm = useCallback(async () => {
    setPhase('disconnecting');
    // Clear any prior dialog error before retrying (AC-M365LOC-005).
    setDisconnectError(null);
    try {
      await disconnectM365();
      focusConnectOnIdleRef.current = true;
      setPhase('idle');
      setErrorState(null);
      setConnectedAt(null);
      setConfirmOpen(false);
    } catch (err) {
      // Keep the last confirmed connected state + keep the dialog open (originating-dialog error
      // rule). Surface the localized recovery outcome in the dialog and leave the confirm action
      // available to retry after the request settles. Close only on success or explicit cancel.
      setPhase('connected');
      setDisconnectError({ code: readErrorCode(err) });
    }
  }, []);

  const onDialogCancel = useCallback(() => {
    setConfirmOpen(false);
    setDisconnectError(null);
  }, []);

  // After a SUCCESSFUL disconnect the card returns to idle and the Disconnect trigger unmounts —
  // ConfirmDialog's own close effect (a child, so it runs first in this commit) tries to restore
  // focus to that now-gone trigger and silently no-ops. Claim focus for Connect once it is back in
  // the DOM (AC-M365LOC-005). Never fires on the initial not-connected mount (the flag starts false).
  useEffect(() => {
    if (focusConnectOnIdleRef.current && phase === 'idle') {
      focusConnectOnIdleRef.current = false;
      connectButtonRef.current?.focus();
    }
  }, [phase]);

  // Entitlement gate — the only FE gate (AC-M365SEP-016). Hooks above run unconditionally
  // (rules-of-hooks). PMO role is no longer a gate (FR-M365SEP-011). When rendered on the
  // personal integrations surface with showUnavailable=true, render an informative unavailable
  // state rather than leaving the page blank (TA-017).
  if (!entitled) {
    if (!showUnavailable) return null;
    return (
      <Card className={bare ? BARE_CARD : 'mb-3.5 p-4'} data-testid="m365-connection-card">
        <div className="flex items-center gap-2">
          <Icon name="plug" />
          <h2 className="text-group font-semibold text-foreground">
            {t('integrations.personalM365.heading', 'Microsoft 365')}
          </h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground" data-testid="m365-unavailable-msg">
          {t(
            'integrations.personalM365.errors.notEntitled',
            "Your organization isn't enabled for the Microsoft 365 integration yet.",
          )}
        </p>
      </Card>
    );
  }

  const isConnected = phase === 'connected' || phase === 'disconnecting';
  // Connect is offered whenever the user is NOT confirmed connected (idle / connecting / reconnect
  // / revoked / error). It is withheld while the truth is still loading or unknown — we do not offer
  // an action on an unconfirmed state.
  const showConnect =
    phase === 'idle' || phase === 'connecting' || phase === 'org-approved' || phase === 'reconnect' || phase === 'revoked' || phase === 'error';
  const showDisconnect = isConnected;

  return (
    <Card className={bare ? BARE_CARD : 'mb-3.5 p-4'} data-testid="m365-connection-card">
      <div className="flex items-center gap-2">
        <Icon name="plug" />
        <h2 className="text-group text-foreground font-semibold">
          {t('integrations.personalM365.heading', 'Microsoft 365')}
        </h2>
      </div>

      {isConnected ? (
        <p
          className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
          data-testid="m365-connected-msg"
        >
          <Icon name="check" className="mt-[3px] size-3.5 shrink-0 text-success-text" aria-hidden="true" />
          <span>
            {connectedAt
              ? t('integrations.personalM365.state.connectedSince', {
                  defaultValue: 'Connected since {{date}}. You can disconnect any time.',
                  date: formatDay(connectedAt),
                })
              : t('integrations.personalM365.state.connected', 'Connected. You can disconnect any time.')}
          </span>
        </p>
      ) : phase === 'org-approved' ? (
        <p
          className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
          data-testid="m365-org-approved-msg"
          role="status"
        >
          <Icon name="check" className="mt-[3px] size-3.5 shrink-0 text-success-text" aria-hidden="true" />
          <span>
            {t(
              'integrations.personalM365.state.organizationApproved',
              'Your organization has approved the PMO Portal app in Microsoft 365. Connect your own Microsoft 365 account to continue.',
            )}
          </span>
        </p>
      ) : phase === 'reconnect' ? (
        <p
          className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
          data-testid="m365-reconnect-msg"
        >
          <Icon name="alert" className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {t(
              'integrations.personalM365.state.reconnect',
              'The Microsoft 365 connection expired. Please reconnect to continue.',
            )}
          </span>
        </p>
      ) : phase === 'revoked' ? (
        <p
          className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
          data-testid="m365-revoked-msg"
        >
          <Icon name="alert" className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
          <span>
            {t(
              'integrations.personalM365.state.revoked',
              'The Microsoft 365 connection was revoked. Connect again to continue.',
            )}
          </span>
        </p>
      ) : phase === 'unknown' ? (
        <p
          className="mt-2 flex items-start gap-1.5 text-sm text-muted-foreground"
          data-testid="m365-unknown-msg"
          role="alert"
        >
          <Icon name="alert" className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
          {/* The sentence and its action share one centred row (F3b): on the flex row itself the 30px
              button was the tallest child, so `items-start` left it hanging about 3px below the 20px
              sentence line. The icon stays outside that row on `items-start` + `mt-[3px]`, so a wrapped
              sentence still keeps its icon on the FIRST line (AC-M365LOC-008). */}
          <span className="flex min-w-0 flex-col items-start gap-2">
            <span>
              {errorState
                ? localizedError(t, errorState.code, 'status')
                : t('integrations.personalM365.state.unknown', M365_STATUS_UNKNOWN_ENGLISH)}
            </span>
            {/* F8 (Director sitting): one word. "Retry status" is a label the reader never asked for
                and it wrapped onto two lines inside this button; the action beside the unconfirmed
                status is Retry. */}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setErrorState(null);
                setPhase('loading');
                setStatusFetchAttempt((attempt) => attempt + 1);
              }}
            >
              {t('administration:integrations.personalM365.action.retryStatus', 'Retry')}
            </Button>
          </span>
        </p>
      ) : phase === 'loading' ? (
        <p className="mt-2 text-sm text-muted-foreground" data-testid="m365-loading-msg">
          {t('integrations.personalM365.state.loading', 'Checking Microsoft 365 connection status…')}
        </p>
      ) : phase === 'error' && errorState ? (
        <p
          className="mt-2 flex items-start gap-1.5 text-sm text-destructive-text"
          data-testid="m365-error-msg"
          role="alert"
        >
          <Icon name="alert" className="mt-[3px] size-3.5 shrink-0" aria-hidden="true" />
          <span>{localizedError(t, errorState.code, errorState.origin)}</span>
        </p>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          {t(
            'integrations.personalM365.state.notConnected',
            'Not connected. Connect your own Microsoft 365 account to let PMO Portal access the OneDrive files, Teams, and calendar information available through your account.',
          )}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {showConnect && !isConnected && (
          <Button
            ref={connectButtonRef}
            variant="outline"
            onClick={onConnect}
            loading={phase === 'connecting'}
            data-testid="m365-connect-btn"
          >
            {phase === 'reconnect' || phase === 'revoked'
              ? t('integrations.personalM365.action.reconnect', 'Reconnect Microsoft 365')
              : t('integrations.personalM365.action.connect', 'Connect Microsoft 365')}
          </Button>
        )}
        {showDisconnect && (
          <Button
            variant="outline"
            onClick={() => setConfirmOpen(true)}
            disabled={phase === 'disconnecting'}
            data-testid="m365-disconnect-btn"
          >
            {t('integrations.personalM365.action.disconnect', 'Disconnect')}
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        tone="destructive"
        title={t('integrations.personalM365.confirm.title', 'Disconnect Microsoft 365?')}
        description={
          <>
            {t(
              'integrations.personalM365.confirm.description',
              'Disconnecting removes this Microsoft 365 account connection. PMO Portal can no longer access the OneDrive files, Teams, and calendar information available through this account until you reconnect. You can reconnect at any time.',
            )}
            {disconnectError && (
              <DisconnectErrorAlert
                headline={t(
                  'integrations.personalM365.errors.disconnectFailureHeadline',
                  "We couldn't confirm the disconnect. The last confirmed status is still connected.",
                )}
                body={localizedError(t, disconnectError.code, 'disconnect')}
              />
            )}
          </>
        }
        confirmLabel={t('integrations.personalM365.confirm.confirm', 'Disconnect')}
        cancelLabel={t('integrations.personalM365.confirm.cancel', 'Cancel')}
        loading={phase === 'disconnecting'}
        onConfirm={onDisconnectConfirm}
        onCancel={onDialogCancel}
      />
    </Card>
  );
};

export default M365ConnectionCard;
