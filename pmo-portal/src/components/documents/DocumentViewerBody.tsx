import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { TFunction } from 'i18next';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import type { ViewerState } from './viewerContext';
import type { PreviewFailureKind, PreviewResult } from './types';

/** Embedded providers run scripts and forms of their own origin; nothing else is granted. */
const EMBED_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups';

function failureText(t: TFunction, kind: PreviewFailureKind, place: string): string {
  switch (kind) {
    case 'access_denied':
      return t('failure.accessDenied', "Your Microsoft account can't open this file. Ask the owner for access, or open it in {{place}}.", { place });
    case 'not_connected':
    case 'connection_stale':
      return t('failure.notConnected', 'Connect your Microsoft account to preview this file.');
    case 'consent_needed':
      return t('failure.consentNeeded', 'Reconnect your Microsoft account to preview this file.');
    case 'not_found':
      return t('failure.notFound', 'This file is not available. It may have been moved or deleted.');
    case 'unsupported':
      return t('failure.unsupported', "Preview isn't available for this file type.");
    case 'too_large':
      return t('failure.tooLarge', 'This file is too large to preview. Download it to read it.');
    case 'no_file':
      return t('failure.noFile', 'No file is attached.');
    case 'rate_limited':
      return t('failure.rateLimited', 'Microsoft is busy right now. Try again in a moment.');
    default:
      return t('failure.unavailable', "The preview couldn't be loaded. Try again.");
  }
}

const NEEDS_CONNECTION: ReadonlySet<PreviewFailureKind> = new Set(['not_connected', 'connection_stale', 'consent_needed']);
const CAN_RETRY: ReadonlySet<PreviewFailureKind> = new Set(['unavailable', 'expired', 'rate_limited']);

/** The frame takes the dialog's whole remaining height; the floor keeps it usable when a notice or recovery UI shares the body. */
const FRAME_CLASS = 'min-h-[320px] w-full flex-1 border-0';

function Preview({ result, name, onRenderError, t }: { result: PreviewResult; name: string; onRenderError: () => void; t: TFunction }) {
  switch (result.mode) {
    case 'image':
      // Contained in the area, never scaled past its natural size (no width/height, only maxima).
      return (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <img src={result.url} alt={name} onError={onRenderError} className="max-h-full max-w-full object-contain" />
        </div>
      );
    case 'pdf':
      return <iframe src={result.url} title={name} tabIndex={0} referrerPolicy="no-referrer" className={FRAME_CLASS} />;
    case 'text':
      // The file's characters only: React writes them as a text node, so markup in the file is never parsed.
      return (
        <pre role="region" aria-label={name} tabIndex={0} className="min-h-0 w-full flex-1 overflow-auto whitespace-pre-wrap break-words font-mono text-control text-foreground">
          {result.text}
        </pre>
      );
    case 'embed':
      return (
        <>
          <iframe
            src={result.url}
            title={name}
            tabIndex={0}
            sandbox={EMBED_SANDBOX}
            referrerPolicy="no-referrer"
            className={FRAME_CLASS}
          />
          {/* A blank public-viewer frame is indistinguishable from success: the escape hatch is always shown. */}
          {result.provider === 'office-online' && (
            <p className="shrink-0 text-support text-muted-foreground">{t('viewer.officeBlankHint', 'If the preview stays blank, download the file.')}</p>
          )}
        </>
      );
    default:
      return <Failure kind="unsupported" place="" t={t} />;
  }
}

function RetryButton({ seconds, onRetry, t }: { seconds: number; onRetry: () => void; t: TFunction }) {
  const [wait, setWait] = useState(seconds);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setInterval(() => setWait((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(timer);
  }, [wait > 0]); // eslint-disable-line react-hooks/exhaustive-deps -- one interval per countdown
  return (
    <Button variant="outline" disabled={wait > 0} onClick={onRetry}>
      <Icon name="refresh" />
      {wait > 0 ? t('viewer.retryIn', 'Retry in {{seconds}}s', { seconds: wait }) : t('viewer.retry', 'Retry')}
    </Button>
  );
}

function Failure({ kind, place, retryAfterSeconds, onRetry, t }: {
  kind: PreviewFailureKind; place: string; retryAfterSeconds?: number; onRetry?: () => void; t: TFunction;
}) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-border bg-muted/50 p-4">
      <p className="flex items-start gap-2 text-control text-foreground">
        <Icon name="alert" className="mt-0.5 shrink-0 text-muted-foreground" />
        <span>{failureText(t, kind, place)}</span>
      </p>
      {NEEDS_CONNECTION.has(kind) && (
        <Link to="/integrations" className={buttonClasses('outline', 'sm')}>
          {t('viewer.openIntegrations', 'Open My integrations')}
        </Link>
      )}
      {CAN_RETRY.has(kind) && onRetry && <RetryButton seconds={kind === 'rate_limited' ? retryAfterSeconds ?? 0 : 0} onRetry={onRetry} t={t} />}
    </div>
  );
}

export function DocumentViewerBody({ state, onRetry, onRenderError, t }: {
  state: Exclude<ViewerState, { phase: 'closed' | 'loading' }>;
  onRetry: () => void;
  onRenderError: () => void;
  t: TFunction;
}) {
  return state.phase === 'failed'
    ? <Failure kind={state.kind} place={state.target.sourceLabel} retryAfterSeconds={state.retryAfterSeconds} onRetry={onRetry} t={t} />
    : <Preview result={state.result} name={state.target.name} onRenderError={onRenderError} t={t} />;
}
