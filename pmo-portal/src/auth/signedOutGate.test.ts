import { afterEach, describe, expect, it, vi } from 'vitest';
import { signedOutGate } from './signedOutGate';

describe('AC-S20 signed-out gate', () => {
  afterEach(() => signedOutGate.open());
  const inner = () => vi.fn(async () => new Response('ok')) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

  it('passes every request while a session is in use', async () => {
    const send = inner();
    await signedOutGate.wrap(send)('https://x.test/rest/v1/projects');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends no data request after the sign-out, for a string, a URL or a Request', async () => {
    const send = inner();
    const guarded = signedOutGate.wrap(send);
    signedOutGate.close();
    await expect(guarded('https://x.test/rest/v1/projects')).rejects.toMatchObject({ name: 'AbortError' });
    await expect(guarded(new URL('https://x.test/functions/v1/agent'))).rejects.toMatchObject({ name: 'AbortError' });
    await expect(guarded(new Request('https://x.test/storage/v1/object/a'))).rejects.toMatchObject({ name: 'AbortError' });
    expect(send).not.toHaveBeenCalled();
  });

  it('still sends auth requests after the sign-out, so a person can sign in again', async () => {
    const send = inner();
    signedOutGate.close();
    await signedOutGate.wrap(send)('https://x.test/auth/v1/token?grant_type=password');
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends data requests again once a session is applied', async () => {
    const send = inner();
    signedOutGate.close();
    signedOutGate.open();
    await signedOutGate.wrap(send)('https://x.test/rest/v1/projects');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
