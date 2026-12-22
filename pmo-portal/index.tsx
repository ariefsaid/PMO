
import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import Startup from './Startup';
import { AppUpdateNotice } from '@/src/components/AppUpdateNotice';
import { installChunkReloadGuard } from '@/src/lib/chunkReload';
import { registerServiceWorker, subscribeAppUpdate, getAppUpdateState } from '@/src/lib/pwa';
import { startEarlyShellBootstrap } from '@/src/lib/db/shellBootstrap';
import { preloadAfterShell } from '@/src/lib/preloadAfterShell';

// A stale lazy-route chunk (old tab, new deploy) auto-reloads ONCE — 2026-07-13
// hardening fix (root cause: live PostHog captured
// "Failed to fetch dynamically imported module" with no recovery).
installChunkReloadGuard();

// #2713: Minimal service worker for PWA home-screen icon installability (NO offline caching).
registerServiceWorker();

// Suppress MetaMask extension errors and ResizeObserver errors from the preview overlay
window.addEventListener('unhandledrejection', (event) => {
  if (event.reason && typeof event.reason.message === 'string' && event.reason.message.includes('MetaMask')) {
    event.preventDefault();
  }
});

const originalError = console.error;
console.error = (...args) => {
  if (args[0] && typeof args[0] === 'string' && args[0].includes('MetaMask')) {
    return;
  }
  originalError.call(console, ...args);
};

window.addEventListener('error', (event) => {
  if (event.message.includes('ResizeObserver loop') || event.message.includes('MetaMask')) {
    event.preventDefault();
  }
});

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// F4a: the sign-in read runs while React and the startup code start, not after the first effect.
startEarlyShellBootstrap();
// #3617: the route table loads beside the startup code, not inside it; it starts this page's code once it lands.
// MP 1.6: the table arrives at once; this page's own files start after the shell's first paint, so they do not compete with the sign-in read.
void import('./routePreload').then(({ preloadForPath }) => preloadAfterShell(() => preloadForPath(window.location.pathname)), () => undefined);
const root = ReactDOM.createRoot(rootElement);
// The update notice is its own tiny root, created only when a newer release is actually waiting.
// It is imported STATICALLY, not as a lazy chunk: a kept old build's worker never precached the lazy
// chunk and the host no longer serves a retired build's files, so the import 404'd on the first
// reopen after a release and the person never heard that a new version was ready (AC-PWA-021 step 2).
// Static keeps the notice inside the precached entry; it is small (no precache-list change).
const mountUpdateNotice = (): void => {
  if (getAppUpdateState().status === 'none') return;
  unsubscribeNotice();
  const host = document.createElement('div');
  document.body.appendChild(host);
  ReactDOM.createRoot(host).render(<AppUpdateNotice />);
};
const unsubscribeNotice = subscribeAppUpdate(mountUpdateNotice);
root.render(
  <React.StrictMode>
    <Startup />
  </React.StrictMode>
);
