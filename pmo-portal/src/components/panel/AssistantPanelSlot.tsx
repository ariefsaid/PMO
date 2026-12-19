import React, { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';

// Perf: the panel pulls markdown, the viewspec compiler and the chart widgets (recharts) — none needed for
// first paint. Own chunk, fetched and mounted on first open only; it then stays mounted (transcript survives close→open).
// The runtime state (open, thread, prefill) lives in the agent runtime context, not in the panel.
const loadPanel = () => import('./AssistantPanel').then((m) => ({ default: m.AssistantPanel }));
const makePanel = () => lazyWithPreload(loadPanel);

/** Contains a failed panel chunk to the panel: the shell keeps working, Retry re-imports. */
const PanelLoadFailed: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const { t } = useTranslation('assistantPanel');
  return (
    <div role="alert" className="fixed bottom-4 right-4 z-40 rounded-lg border border-border bg-card p-3 text-panel shadow-sm">
      <p className="text-foreground">{t('loadFailed', 'The assistant could not load.')}</p>
      <button
        type="button"
        className="mt-2 rounded-md border border-border px-3 py-1 text-xs font-medium hover:bg-accent"
        onClick={onRetry}
      >
        {t('retry', 'Retry')}
      </button>
    </div>
  );
};

class PanelBoundary extends React.Component<
  { onRetry: () => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <PanelLoadFailed
        onRetry={() => {
          this.props.onRetry();
          this.setState({ failed: false });
        }}
      />
    );
  }
}

export const AssistantPanelSlot: React.FC<{ open: boolean }> = ({ open }) => {
  const [Panel, setPanel] = useState(makePanel);
  const [everOpened, setEverOpened] = useState(open);
  if (open && !everOpened) setEverOpened(true);
  // Focus owner at the moment of opening: the panel may mount after that, when focus has already moved to <body>.
  const openerRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    openerRef.current = open ? (document.activeElement as HTMLElement | null) : null;
  }, [open]);
  // React.lazy swallows its own rejection, so start the import in a void-style call: the rejection
  // then reaches the stale-chunk reload guard exactly as a route chunk's does.
  useEffect(() => {
    if (!everOpened) return;
    Panel.preload().catch((reason: unknown) => {
      window.dispatchEvent(
        new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason }),
      );
    });
  }, [Panel, everOpened]);
  if (!everOpened) return null;
  return (
    <PanelBoundary onRetry={() => setPanel(makePanel)}>
      <Suspense fallback={null}>
        <Panel openerRef={openerRef} />
      </Suspense>
    </PanelBoundary>
  );
};
