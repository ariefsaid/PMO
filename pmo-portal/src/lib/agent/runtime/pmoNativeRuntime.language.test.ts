/**
 * FR-ACG-054 / AC-ACG-033: the panel sends the user's app language with every turn.
 *
 * The adapter reads the app's i18next language at POST time (not at run creation), so a language
 * switch mid-conversation takes effect on the next message. i18next is mocked here: the real
 * instance is bootstrapped by the app shell, which a unit test does not run.
 */
import { it, expect, vi } from 'vitest';

vi.mock('i18next', () => ({ default: { language: 'id', resolvedLanguage: undefined } }));

const { PmoNativeRuntime } = await import('./pmoNativeRuntime');

async function bodyOf(context?: Record<string, unknown>) {
  const fetchImpl = vi.fn().mockResolvedValue({ ok: false, body: null, headers: new Headers() });
  const rt = new PmoNativeRuntime({ getJwt: () => 'jwt', fnUrl: 'https://x/fn', fetchImpl: fetchImpl as never });
  const run = await rt.createRun({ goal: 'hi', context: context as never });
  for await (const _ of rt.subscribe(run.id)) { /* drain */ }
  return JSON.parse(fetchImpl.mock.calls[0][1].body as string) as { context?: Record<string, unknown> };
}

it('AC-ACG-033 the run context carries the app language as `id` when the UI is Bahasa', async () => {
  expect((await bodyOf()).context?.language).toBe('id');
});

it('AC-ACG-033 the language rides alongside the other context hints', async () => {
  const body = await bodyOf({ route: '/material-requests' });
  expect(body.context?.route).toBe('/material-requests');
  expect(body.context?.language).toBe('id');
});
