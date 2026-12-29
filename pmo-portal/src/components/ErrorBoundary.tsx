import React from 'react';
import i18next from 'i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { captureHandledError, safeTrack } from '@/src/lib/analytics';
import { isChunkLoadError } from '@/src/lib/chunkReload';

/**
 * App-level error boundary (reliability harden #4).
 *
 * A render-time throw anywhere below this boundary is caught and replaced with a
 * calm, token-styled fallback instead of white-screening the whole SPA. The
 * fallback offers three recoveries:
 *   • Try again  — resets the boundary (clears the error, re-renders children).
 *   • Home       — a real <a href="/"> so it works even if the router itself threw.
 *   • Reload     — full page reload as the last resort.
 *
 * When a page part did not download (#3332), Reload is the main action and Try again moves under the
 * other options: React keeps a failed lazy import, so only a reload can fetch it. The page never reloads here
 * without a press, so this screen cannot start a reload loop.
 *
 * `onReset` lets a parent re-arm whatever it controls (e.g. flip a crashing prop)
 * when the user clicks Try again, in the same tick the boundary clears its state.
 */
export interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/** The boundary is a class (no hooks) and may catch before i18n is ready: fall back to English. */
const t = (key: string, fallback: string): string => (i18next.isInitialized ? i18next.t(key, { ns: 'common', defaultValue: fallback }) : fallback);

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    // Surface to the console so it is observable in dev/CI and captured by any
    // console-forwarding error reporter. We intentionally do not swallow it silently.
    console.error('ErrorBoundary caught a render error:', error, info.componentStack);
    safeTrack(() =>
      captureHandledError({
        name: error.name,
        message: error.message,
        componentStack: info.componentStack ?? undefined,
      }),
    );
  }

  private handleReset = (): void => {
    this.setState({ error: null });
  };

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): React.ReactNode {
    if (this.state.error === null) return this.props.children;

    const notDownloaded = isChunkLoadError(this.state.error);
    const retryLabel = t('ui.errorBoundary.retry', 'Try again');
    const reloadLabel = t('ui.errorBoundary.reload', 'Reload');
    return (
      <main className="flex min-h-[60vh] w-full items-center justify-center p-6">
        <div role="alert" aria-live="assertive" className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-foreground">{notDownloaded ? t('ui:errorBoundary.downloadTitle', 'This page did not load') : t('ui.errorBoundary.title', 'Something went wrong')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {notDownloaded
              ? t('ui:errorBoundary.downloadBody', 'Part of the page did not download. Check your connection, then reload the page.')
              : t('ui.errorBoundary.body', 'The page hit an unexpected error. You can try again, or return to the Dashboard.')}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button variant="primary" onClick={notDownloaded ? this.handleReload : this.handleReset}>
              {notDownloaded ? reloadLabel : retryLabel}
            </Button>
            {/* Real anchor so navigation works even when the router is the thing that threw. */}
            <a
              href="/"
              className={buttonClasses('outline')}
            >
              {t('ui.errorBoundary.home', 'Dashboard')}
            </a>
          </div>
          <details className="mt-4 text-control text-muted-foreground">
            <summary className="cursor-pointer">{t('ui:errorBoundary.more', 'More recovery options')}</summary>
            <Button variant="ghost" className="mt-2" onClick={notDownloaded ? this.handleReset : this.handleReload}>{notDownloaded ? retryLabel : reloadLabel}</Button>
          </details>
        </div>
      </main>
    );
  }
}
