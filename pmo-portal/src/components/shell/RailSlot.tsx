import React, { Suspense, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { type PreloadableLazy } from '@/src/lib/lazyWithPreload';
import { RailDrawerContext } from './railDrawerContext';
import type { RailProps } from './Rail';
import { reloadOnceForChunkError } from '@/src/lib/chunkReload';

/**
 * The shell's rail slot while the rail module downloads (#3534). The drawer opens at once and says what it waits for.
 * The persistent rail keeps its grid column, with the same look as the rail, so the content beside it never shifts or waits.
 */
export const RailLoading: React.FC = () => {
  const { t } = useTranslation('home');
  const inDrawer = useContext(RailDrawerContext);
  const text = t('nav.railLoading', 'Loading navigation…');
  if (inDrawer) return <p role="status" className="p-4 text-control text-muted-foreground">{text}</p>;
  return <aside style={{ gridArea: 'rail' }} className="min-h-0 border-r border-border bg-[hsl(var(--surface-panel))]"><span role="status" className="sr-only">{text}</span></aside>;
};

const RailFailed: React.FC<{ onRetry: (event: React.MouseEvent<HTMLButtonElement>) => void }> = ({ onRetry }) => {
  const { t } = useTranslation('home');
  const inDrawer = useContext(RailDrawerContext);
  return (
    <div role="alert" style={inDrawer ? undefined : { gridArea: 'rail' }} className="flex flex-col items-start gap-2 p-4 text-control">
      <p className="text-muted-foreground">{t('nav.railFailed', 'Navigation did not load.')}</p>
      <button type="button" onClick={onRetry} className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-surface-hover">
        {t('nav.railRetry', 'Try again')}
      </button>
    </div>
  );
};

type LazyRail = PreloadableLazy<React.ComponentType<RailProps>>;
type RenderedRail = React.LazyExoticComponent<React.ComponentType<RailProps>>;

/**
 * React keeps a lazy component's rejection for good. The slot therefore keeps the lazy to render per source:
 * the source itself until an import fails, then a fresh lazy over the same memoised loader (which forgets a
 * failed import). A retry and any later mount (drawer reopened, breakpoint crossed) both take the fresh one.
 */
const current = new WeakMap<LazyRail, RenderedRail>();
const lazyFor = (source: LazyRail): RenderedRail => current.get(source) ?? source;

/** Runs when the rail has rendered. After a keyboard retry the button is gone, so focus goes to the first destination. */
const Arrived: React.FC<{ onArrive: (sentinel: HTMLElement) => void }> = ({ onArrive }) => {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => { if (ref.current) onArrive(ref.current); }, [onArrive]);
  return <span ref={ref} hidden />;
};

/**
 * A failed rail import must leave the person a way on: a message and a retry, never an empty slot.
 * A stale chunk (a deploy since this tab loaded) cannot succeed by retrying: Try again reloads the tab once
 * through the shared one-shot rule, never on its own, so unsaved work is never lost without a press.
 */
class RailBoundary extends React.Component<{ source: LazyRail; props: RailProps }, { failed: boolean; Rail: RenderedRail }> {
  state = { failed: false, Rail: lazyFor(this.props.source) };
  private message = '';
  private refocus = false;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.message = error instanceof Error ? error.message : '';
    const { source } = this.props;
    current.set(source, React.lazy(source.preload));
  }

  private retry = (event: React.MouseEvent<HTMLButtonElement>) => {
    try {
      if (reloadOnceForChunkError(this.message)) return;
    } catch { /* storage unavailable: retry in place */ }
    this.refocus = event.detail === 0 && document.activeElement === event.currentTarget;
    this.setState({ failed: false, Rail: lazyFor(this.props.source) });
  };

  private arrived = (sentinel: HTMLElement) => {
    if (!this.refocus) return;
    this.refocus = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    sentinel.previousElementSibling?.querySelector<HTMLElement>('a[href]:not([aria-disabled="true"])')?.focus();
  };

  render() {
    if (this.state.failed) return <RailFailed onRetry={this.retry} />;
    const { Rail } = this.state;
    return (
      <Suspense fallback={<RailLoading />}>
        <Rail {...this.props.props} />
        <Arrived onArrive={this.arrived} />
      </Suspense>
    );
  }
}

/** The shell's rail slot: the lazily loaded rail with its own loading and failure states, so only this slot ever waits. */
export const RailSlot: React.FC<{ source: LazyRail } & RailProps> = ({ source, ...props }) => (
  <RailBoundary source={source} props={props} />
);
