import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, type DataRouter } from 'react-router';
import { loadingCopy } from '@/src/lib/i18n/loading';

function PendingNavigation() {
  const [phase, setPhase] = useState<'quiet' | 'loading' | 'slow'>('quiet');
  useEffect(() => {
    const show = setTimeout(() => setPhase('loading'), 200);
    const slow = setTimeout(() => setPhase('slow'), 5000);
    return () => { clearTimeout(show); clearTimeout(slow); };
  }, []);

  if (phase === 'quiet') return null;
  const copy = loadingCopy();
  return (
    <div role="status" aria-label={copy.page} data-loading-feedback="navigation"
      className="pointer-events-none fixed inset-x-0 top-0 z-[900] text-center">
      <div aria-hidden="true" className="h-1 overflow-hidden bg-muted">
        <div className="h-full w-1/3 bg-primary motion-safe:animate-[route-progress_1.2s_ease-in-out_infinite] motion-reduce:w-full" />
      </div>
      {phase === 'slow'
        ? <span className="inline-block rounded-b-md border bg-background px-3 py-1 text-sm text-foreground">{copy.slow}</span>
        : <span className="sr-only">{copy.page}</span>}
    </div>
  );
}

/** The data router can be idle while React still displays the previous location during a lazy import. */
export function NavigationFeedback({ router }: { router: DataRouter }) {
  const committed = useLocation();
  const destination = useSyncExternalStore(router.subscribe, () =>
    (router.state.navigation.location ?? router.state.location).key);
  return committed.key === destination ? null : <PendingNavigation key={destination} />;
}
