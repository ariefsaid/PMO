import { Suspense } from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { AppProviders } from './src/auth/AppProviders';
import { LoadingFallback } from './components/LoadingFallback';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { I18nProvider } from './src/lib/i18n/I18nProvider';
import { InitialHomeRead } from './src/lib/InitialHomeRead';
import { InitialRouteRead } from './src/lib/InitialRouteRead';

const StartupApp = lazyWithPreload(() => import('./startupApp'));

// The boundary sits above the lazy import: a chunk that fails twice (the one guarded reload already
// spent) shows the recoverable error screen, never a blank page.
export default function Startup() {
  return <ErrorBoundary><AppProviders><InitialHomeRead /><InitialRouteRead /><I18nProvider><Suspense fallback={<LoadingFallback />}><StartupApp /></Suspense></I18nProvider></AppProviders></ErrorBoundary>;
}
