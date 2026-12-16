import { lazyWithPreload } from '@/src/lib/lazyWithPreload';

// Creation and detail start one shared import alongside their reads (#1834).
// An optional download failure must never trigger a stale-route reload.
const editor = lazyWithPreload(() => import('./MinutesEditor'));
export const preloadMinutesEditor = () => editor.preload().catch(() => null);
