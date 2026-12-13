import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReadsHarness } from '@/test/readInventory';
import { recordReads } from '@/test/readCalls';
import { setHidePricesActive, setPricesHidden } from '@/src/lib/priceReadPath';
import ProcurementPage from './Procurement';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); setHidePricesActive(null); });

it('shows exact counts before starting the complete list and then loads every row', async () => {
  setHidePricesActive(false);
  setPricesHidden(false);
  const calls = recordReads();
  const otherFetch = globalThis.fetch;
  const pending: Array<(response: Response) => void> = [];
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.pathname.endsWith('/procurements') && method === 'HEAD') {
      return new Promise<Response>((resolve) => pending.push(resolve));
    }
    return otherFetch(input, init);
  }));
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  render(<ReadsHarness role="Admin" path="/procurement" route="/procurement"><ProcurementPage /></ReadsHarness>);
  await waitFor(() => expect(pending).toHaveLength(2));
  expect(calls.filter((call) => call.name === 'rest/procurements')).toHaveLength(0);
  await act(async () => {
    pending[0](new Response(null, { headers: { 'content-range': '*/8' } }));
    pending[1](new Response(null, { headers: { 'content-range': '*/2' } }));
  });
  expect(await screen.findByText(/8 purchases, 2 need approval/i)).toBeInTheDocument();
  expect(calls.filter((call) => call.name === 'rest/procurements')).toHaveLength(0);
  await act(async () => {
    frames.splice(0).forEach((frame) => frame(0));
    frames.splice(0).forEach((frame) => frame(16));
  });
  await waitFor(() => expect(calls.some((call) => call.name === 'rest/procurements' && call.method === 'GET')).toBe(true));
});

it('falls back to the complete list when the counts cannot be read', async () => {
  setHidePricesActive(false);
  setPricesHidden(false);
  const calls = recordReads();
  const otherFetch = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (url.pathname.endsWith('/procurements') && method === 'HEAD') {
      return Promise.resolve(new Response(JSON.stringify({ message: 'unavailable' }), { status: 400, headers: { 'content-type': 'application/json' } }));
    }
    return otherFetch(input, init);
  }));
  render(<ReadsHarness role="Admin" path="/procurement" route="/procurement"><ProcurementPage /></ReadsHarness>);
  await waitFor(() => expect(calls.some((call) => call.name === 'rest/procurements' && call.method === 'GET')).toBe(true));
});
