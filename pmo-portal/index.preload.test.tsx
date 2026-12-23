import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ preloadForPath: vi.fn(), render: vi.fn(), startEarlyShellBootstrap: vi.fn() }));
vi.mock('@/src/lib/db/shellBootstrap', () => ({ startEarlyShellBootstrap: h.startEarlyShellBootstrap }));
vi.mock('./index.css', () => ({}));
vi.mock('./routePreload', () => ({ preloadForPath: h.preloadForPath }));
vi.mock('./Startup', () => ({ default: () => null }));
vi.mock('@/src/lib/chunkReload', () => ({ installChunkReloadGuard: () => {} }));
vi.mock('react-dom/client', () => ({ default: { createRoot: () => ({ render: h.render }) }, createRoot: () => ({ render: h.render }) }));

describe('#2100 the opening route starts loading before the app renders', () => {
  beforeEach(() => {
    vi.resetModules();
    h.preloadForPath.mockClear();
    h.render.mockClear();
    h.startEarlyShellBootstrap.mockClear();
    document.body.innerHTML = '<div id="root"></div>';
  });

  // #3617: the route table loads beside the startup code, so the entry requests it before the first render and
  // starts the deep link's code once it lands.
  it('preloads the deep link the browser opened with', async () => {
    window.history.pushState({}, '', '/projects/p1?view=timeline');
    await import('./index');
    await vi.waitFor(() => expect(h.preloadForPath).toHaveBeenCalledWith('/projects/p1'));
  });

  it('E01-REQ-01: starts the sign-in read once, before React renders', async () => {
    window.history.pushState({}, '', '/');
    await import('./index');
    expect(h.startEarlyShellBootstrap).toHaveBeenCalledTimes(1);
    expect(h.startEarlyShellBootstrap.mock.invocationCallOrder[0]).toBeLessThan(h.render.mock.invocationCallOrder[0]);
  });
});
