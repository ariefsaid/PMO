
import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import Startup from './Startup';
import { preloadForPath } from './routePreload';
import { installChunkReloadGuard } from '@/src/lib/chunkReload';
import { registerServiceWorker, subscribeAppUpdate, getAppUpdateState } from '@/src/lib/pwa';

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

preloadForPath(window.location.pathname);
const root = ReactDOM.createRoot(rootElement);
// The update notice is its own tiny root, created only when a newer release is actually waiting.
const mountUpdateNotice = (): void => {
  if (getAppUpdateState().status === 'none') return;
  unsubscribeNotice();
  const host = document.createElement('div');
  document.body.appendChild(host);
  void import('@/src/components/AppUpdateNotice').then(({ AppUpdateNotice }) => {
    ReactDOM.createRoot(host).render(<AppUpdateNotice />);
  });
};
const unsubscribeNotice = subscribeAppUpdate(mountUpdateNotice);
root.render(
  <React.StrictMode>
    <Startup />
  </React.StrictMode>
);
