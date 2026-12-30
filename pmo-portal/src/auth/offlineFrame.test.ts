// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { offlineFrame } from './offlineFrame';
import { SIGNED_OUT_KEY } from './pendingSignOut';

const URL_ = 'https://x.supabase.co';
const setOnline = (on: boolean) => vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(on);
afterEach(() => { vi.restoreAllMocks(); offlineFrame.end(); offlineFrame.serverLost(); localStorage.clear(); });

describe('offlineFrame: requests while the frame shows a stored profile (#3201)', () => {
  const inner = () => vi.fn(async () => new Response('ok'));

  it.each([
    ['POST', '/rest/v1/tasks'], ['PATCH', '/rest/v1/tasks?id=eq.1'], ['DELETE', '/rest/v1/tasks?id=eq.1'], ['POST', '/rest/v1/rpc/approve'],
    ['POST', '/functions/v1/push'], ['POST', '/storage/v1/object/a'], ['PUT', '/auth/v1/user'], ['POST', '/auth/v1/oauth/authorizations/1/consent'],
  ])('refuses %s %s unsent, and sends it once the frame ends', async (method, path) => {
    const fetchLike = inner();
    const wrapped = offlineFrame.wrap(fetchLike);
    offlineFrame.start();
    await expect(wrapped(URL_ + path, { method })).rejects.toThrow('Failed to fetch');
    await expect(wrapped(new Request(URL_ + path, { method }))).rejects.toThrow('Failed to fetch');
    expect(fetchLike).not.toHaveBeenCalled();
    offlineFrame.end();
    await wrapped(URL_ + path, { method });
    expect(fetchLike).toHaveBeenCalledTimes(1);
  });

  it.each([['POST', '/rest/v1/rpc/shell_bootstrap'], ['GET', '/rest/v1/profiles?id=eq.1'], ['GET', '/auth/v1/user'], ['POST', '/auth/v1/logout?scope=global'], ['POST', '/auth/v1/token?grant_type=password']])(
    'lets the sign-in check pass: %s %s', async (method, path) => {
      const fetchLike = inner();
      offlineFrame.start();
      await offlineFrame.wrap(fetchLike)(URL_ + path, { method });
      expect(fetchLike).toHaveBeenCalledTimes(1);
    });

  it('holds the token renewal until the connection returns, so a failed one does not block the next for a minute', async () => {
    setOnline(false);
    const fetchLike = inner();
    offlineFrame.start();
    const renewal = offlineFrame.wrap(fetchLike)(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' });
    await Promise.resolve();
    expect(fetchLike).not.toHaveBeenCalled();
    setOnline(true);
    window.dispatchEvent(new Event('online'));
    await renewal;
    expect(fetchLike).toHaveBeenCalledTimes(1);
  });

  it('releases the held renewal when the server answers, whatever the browser reports', async () => {
    setOnline(false);
    const fetchLike = inner();
    offlineFrame.start();
    const renewal = offlineFrame.wrap(fetchLike)(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' });
    await Promise.resolve();
    expect(fetchLike).not.toHaveBeenCalled();
    offlineFrame.serverAnswered();
    await renewal;
    expect(fetchLike).toHaveBeenCalledTimes(1);
    // The connection went away again: the next renewal waits.
    offlineFrame.serverLost();
    void offlineFrame.wrap(fetchLike)(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' });
    await Promise.resolve();
    expect(fetchLike).toHaveBeenCalledTimes(1);
  });

  it('holds the renewal of a signed-out session too, so the session can end as soon as the server answers', async () => {
    setOnline(false);
    localStorage.setItem(SIGNED_OUT_KEY, JSON.stringify({ userId: 'u', scope: 'global' }));
    const fetchLike = inner();
    const renewal = offlineFrame.wrap(fetchLike)(`${URL_}/auth/v1/token?grant_type=refresh_token`, { method: 'POST' });
    await Promise.resolve();
    expect(fetchLike).not.toHaveBeenCalled();
    offlineFrame.serverAnswered();
    await renewal;
    expect(fetchLike).toHaveBeenCalledTimes(1);
  });

  it('starts the cached reads at the end of the frame when the server answered but the browser reports no connection', () => {
    setOnline(false);
    offlineFrame.start();
    offlineFrame.serverAnswered();
    expect(onlineManager.isOnline()).toBe(false);
    offlineFrame.end();
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('keeps cached reads waiting through the browser\'s online event until the frame ends', () => {
    const off = onlineManager.subscribe(() => undefined);
    setOnline(false);
    offlineFrame.start();
    expect(onlineManager.isOnline()).toBe(false);
    setOnline(true);
    window.dispatchEvent(new Event('online'));
    expect(onlineManager.isOnline()).toBe(false);
    offlineFrame.end();
    expect(onlineManager.isOnline()).toBe(true);
    window.dispatchEvent(new Event('offline'));
    expect(onlineManager.isOnline()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(onlineManager.isOnline()).toBe(true);
    off();
  });
});
