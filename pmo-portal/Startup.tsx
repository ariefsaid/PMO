import { lazy, Suspense } from 'react';
import { AppProviders } from './src/auth/AppProviders';
import { LoadingFallback } from './components/LoadingFallback';

const StartupApp = lazy(() => import('./startupApp'));

export default function Startup() {
  return <AppProviders><Suspense fallback={<LoadingFallback />}><StartupApp /></Suspense></AppProviders>;
}
