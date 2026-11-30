import { lazy, Suspense } from 'react';
import { AppProviders } from './src/auth/AppProviders';
import { LoadingFallback } from './components/LoadingFallback';
import { I18nProvider } from './src/lib/i18n/I18nProvider';

const StartupApp = lazy(() => import('./startupApp'));

export default function Startup() {
  return <AppProviders><I18nProvider><Suspense fallback={<LoadingFallback />}><StartupApp /></Suspense></I18nProvider></AppProviders>;
}
