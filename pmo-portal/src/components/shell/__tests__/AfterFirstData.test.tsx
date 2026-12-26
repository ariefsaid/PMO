/**
 * Speed map #3014 + #3043: the Approvals badge's read starts after the opening screen's data settled, once for rail and
 * phone bar alike. Proof of gain without a trace: requests issued by the badge before the first data settles = 0, after = the same count read.
 */
import React from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const reads = vi.hoisted(() => ({ started: 0 }));
vi.mock('@/src/hooks/useWaitingForYouCount', () => ({
  // A mounted badge issues its count read in this hook; a mount here stands for "the badge's read started".
  useWaitingForYouCount: () => {
    React.useEffect(() => { reads.started += 1; }, []);
    return { data: 3, isPending: false, isError: false, refetch: vi.fn() };
  },
}));

import { AfterFirstData } from '../AfterFirstData';
import { ApprovalsNavCount } from '../ApprovalsNavCount';
import { useAfterFirstData } from '../afterFirstDataContext';

function GateProbe() {
  return <output data-testid="gate">{useAfterFirstData() ? 'open' : 'closed'}</output>;
}

const auth = { currentUser: { id: 'user-1', org_id: 'org-1' }, role: 'Admin' } as unknown as AuthContextValue;
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function mount(client: QueryClient, content: React.ReactNode = <h1>Opening screen</h1>) {
  return render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <ImpersonationProvider realRole="Admin" demoEligibility="eligible">
          <AfterFirstData>
            <main>{content}</main>
            <ApprovalsNavCount />
            <ApprovalsNavCount badge />
          </AfterFirstData>
        </ImpersonationProvider>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
}

describe('Approvals badge starts after the first screen\'s data', () => {
  beforeEach(() => { vi.useFakeTimers(); reads.started = 0; });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('keeps badge work out of the first paint and rechecks a marker that went pending between frames', async () => {
    mount(new QueryClient(), <h1 data-first-content="ready">Tasks</h1>);
    const heading = screen.getByRole('heading');
    await advance(16);
    expect(reads.started).toBe(0);
    heading.dataset.firstContent = 'pending';
    await advance(64);
    expect(reads.started).toBe(0);
    heading.dataset.firstContent = 'ready';
    await advance(16);
    expect(reads.started).toBe(0);
    await advance(16);
    expect(reads.started).toBe(2);
  });

  it('checks a pending marker once per frame across a burst of cache updates and DOM changes', async () => {
    const client = new QueryClient();
    mount(client, <h1 data-first-content="pending">Project</h1>);
    await advance(50);
    const heading = screen.getByRole('heading');
    const style = vi.spyOn(window, 'getComputedStyle');
    const checks = () => style.mock.calls.filter(([node]) => node === heading).length;
    try {
      for (let i = 0; i < 40; i++) client.setQueryData(['seed', i], i);
      heading.setAttribute('data-first-content', 'ready');
      await advance(1);
      heading.setAttribute('data-first-content', 'pending');
      await advance(1);
      expect(checks()).toBe(0);
      await advance(16);
      expect(checks()).toBe(1);
      expect(reads.started).toBe(0);
      heading.setAttribute('data-first-content', 'ready');
      await advance(50);
      expect(reads.started).toBe(2);
    } finally {
      style.mockRestore();
    }
  });

  it('waits for visible drawer content even when the page behind it is ready or a retry is needed', async () => {
    mount(new QueryClient(), <>
      <h1 data-first-content="ready">Overview</h1>
      {createPortal(<div role="dialog">
        <div data-first-content="pending" data-testid="history">Loading…</div>
      </div>, document.body)}
    </>);
    await advance(400);
    expect(reads.started).toBe(0);
    const history = screen.getByTestId('history');
    history.dataset.firstContent = 'error';
    await advance(10000);
    expect(reads.started).toBe(0);
    history.textContent = 'No changes recorded yet';
    history.dataset.firstContent = 'ready';
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it('does not release reads from an inert drawer over a pending destination', async () => {
    mount(new QueryClient(), <>
      <h1 data-first-content="pending">Overview</h1>
      {createPortal(<div role="dialog" inert>
        <section data-first-content="ready">Previous history</section>
      </div>, document.body)}
    </>);
    await advance(100);
    expect(reads.started).toBe(0);
    screen.getByRole('heading').dataset.firstContent = 'ready';
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it('ignores a CSS-hidden ready dialog while the visible main content is pending', async () => {
    mount(new QueryClient(), <>
      <h1>Overview</h1>
      <section data-first-content="pending">Loading figures</section>
      {createPortal(<div role="dialog" style={{ display: 'none' }}>
        <section data-first-content="ready">Previous history</section>
      </div>, document.body)}
    </>);
    await advance(10_000);
    expect(reads.started).toBe(0);

    act(() => document.querySelector('[role="dialog"]')!.removeAttribute('style'));
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it.each(['transitionend', 'scroll', 'resize'])('waits for the drawer result to enter the viewport on %s', async (event) => {
    mount(new QueryClient(), <>
      <h1 data-first-content="ready">Covered Overview</h1>
      {createPortal(<div role="dialog" data-drawer-panel="">
        <section data-testid="history" data-first-content="ready">First change</section>
      </div>, document.body)}
    </>);
    const history = screen.getByTestId('history');
    const rect = vi.spyOn(history, 'getBoundingClientRect');
    try {
      rect.mockReturnValue(new DOMRect(window.innerWidth + 16, 120, 260, 64));
      await advance(500);
      expect(reads.started).toBe(0);
      rect.mockReturnValue(new DOMRect(16, 120, 260, 64));
      const target = event === 'resize' ? window : screen.getByRole('dialog');
      act(() => target.dispatchEvent(new Event(event, { bubbles: event === 'transitionend' })));
      await advance(50);
      expect(reads.started).toBe(2);
    } finally {
      rect.mockRestore();
    }
  });

  it('waits until the drawer has fully arrived, so the page behind it does not hold up its slide', async () => {
    mount(new QueryClient(), <>
      <h1 data-first-content="ready">Covered Overview</h1>
      {createPortal(<div role="dialog" data-drawer-panel="">
        <section data-testid="history" data-first-content="ready">First change</section>
      </div>, document.body)}
    </>);
    const history = vi.spyOn(screen.getByTestId('history'), 'getBoundingClientRect');
    const panel = vi.spyOn(screen.getByRole('dialog'), 'getBoundingClientRect');
    try {
      history.mockReturnValue(new DOMRect(window.innerWidth - 40, 120, 260, 64));
      panel.mockReturnValue(new DOMRect(window.innerWidth - 56, 0, 292, window.innerHeight));
      await advance(500);
      expect(reads.started).toBe(0);
      history.mockReturnValue(new DOMRect(window.innerWidth - 276, 120, 260, 64));
      panel.mockReturnValue(new DOMRect(window.innerWidth - 292, 0, 292, window.innerHeight));
      act(() => screen.getByRole('dialog').dispatchEvent(new Event('transitionend', { bubbles: true })));
      await advance(50);
      expect(reads.started).toBe(2);
    } finally {
      history.mockRestore();
      panel.mockRestore();
    }
  });

  it('does not wait for good for a drawer that never measures as fully on screen', async () => {
    mount(new QueryClient(), createPortal(<div role="dialog" data-drawer-panel="">
      <section data-testid="history" data-first-content="ready">First change</section>
    </div>, document.body));
    const history = vi.spyOn(screen.getByTestId('history'), 'getBoundingClientRect').mockReturnValue(new DOMRect(16, 120, 260, 64));
    const panel = vi.spyOn(screen.getByRole('dialog'), 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, window.innerWidth + 200, window.innerHeight));
    try {
      await advance(9_000);
      expect(reads.started).toBe(0);
      await advance(1_100);
      expect(reads.started).toBe(2);
    } finally {
      history.mockRestore();
      panel.mockRestore();
    }
  });

  it('rechecks the scoped dialog when its visibility transition ends without a DOM mutation', async () => {
    const nativeGetComputedStyle = window.getComputedStyle.bind(window);
    let dialogOpacity = '0';
    const computedStyle = vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element, pseudoElement?: string | null) => {
      const style = nativeGetComputedStyle(element, pseudoElement);
      return element.matches('[data-gate-dialog]')
        ? new Proxy(style, { get: (target, property) => property === 'opacity' ? dialogOpacity : Reflect.get(target, property, target) })
        : style;
    });
    try {
      mount(new QueryClient(), <>
        <h1>Overview</h1>
        <section data-first-content="pending">Loading figures</section>
        {createPortal(<div role="dialog" data-gate-dialog>
          <section data-first-content="ready">Previous history</section>
        </div>, document.body)}
      </>);
      await advance(100);
      expect(reads.started).toBe(0);

      dialogOpacity = '1';
      const dialog = document.querySelector('[data-gate-dialog]')!;
      expect(window.getComputedStyle(dialog).opacity).toBe('1');
      act(() => dialog.dispatchEvent(new Event('transitionend', { bubbles: true })));
      await advance(50);
      expect(reads.started).toBe(2);
    } finally {
      computedStyle.mockRestore();
    }
  });

  it('skips hidden main markers and waits for the visible first-content marker', async () => {
    mount(new QueryClient(), <>
      <h1>Overview</h1>
      <section hidden data-first-content="ready">Previous tab</section>
      <section data-first-content="pending" data-testid="visible-pending">Loading figures</section>
    </>);
    await advance(400);
    expect(reads.started).toBe(0);

    act(() => screen.getByTestId('visible-pending').setAttribute('data-first-content', 'ready'));
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it('opens when the first home content is ready while the waiting snapshot is pending', async () => {
    const client = new QueryClient();
    void client.fetchQuery({ queryKey: ['home-needs'], queryFn: () => new Promise<number>(() => undefined) });
    render(<QueryClientProvider client={client}><AfterFirstData><main><h1>Dashboard</h1><section data-first-content="ready">Company figures</section><div aria-busy="true">Waits on you: Loading</div></main><GateProbe /></AfterFirstData></QueryClientProvider>);
    await advance(50);
    expect(screen.getByText('Company figures')).toBeInTheDocument();
    expect(screen.getByTestId('gate')).toHaveTextContent('open');
  });

  it('0 badge reads while the opening screen is still fetching; both badges start after it settles', async () => {
    const client = new QueryClient();
    let release!: () => void;
    void client.fetchQuery({ queryKey: ['page'], queryFn: () => new Promise<number>((r) => { release = () => r(1); }) });
    mount(client);
    await advance(1000);
    expect(reads.started).toBe(0);
    expect(screen.queryByText(/3 pending/)).not.toBeInTheDocument();
    release();
    await advance(30);
    expect(reads.started).toBe(2); // rail + phone bar mount together: one gate, the shared reads
    expect(screen.getAllByText(/3 pending/).length).toBe(2);
  });

  it('a screen that fetches nothing still gets its badge (idle)', async () => {
    mount(new QueryClient());
    expect(reads.started).toBe(0);
    await advance(400);
    expect(reads.started).toBe(2);
  });

  it('holds the gate while a transform-only skeleton is visible', async () => {
    mount(new QueryClient(), <><h1>Opening screen</h1><div data-slot="skeleton" className="skel" data-testid="placeholder" /></>);
    await advance(400);
    expect(reads.started).toBe(0);
    act(() => screen.getByTestId('placeholder').remove());
    await advance(30);
    expect(reads.started).toBe(2);
  });

  it('waits for every loading status, even after a preceding status is ready', async () => {
    mount(new QueryClient(), <><h1>Opening screen</h1><p role="status">Ready</p><p role="status">Items loading</p></>);
    await advance(400);
    expect(reads.started).toBe(0);
    act(() => screen.getByText('Items loading').remove());
    await advance(30);
    expect(reads.started).toBe(2);
  });

  it('a screen that never goes quiet keeps the badge read deferred', async () => {
    const client = new QueryClient();
    void client.fetchQuery({ queryKey: ['never'], queryFn: () => new Promise<number>(() => undefined) });
    mount(client);
    await advance(3900);
    expect(reads.started).toBe(0);
    await advance(200);
    expect(reads.started).toBe(0);
  });

  it('does not let the ceiling timer release reads while the opening screen read is pending', async () => {
    const client = new QueryClient();
    void client.fetchQuery({ queryKey: ['opening-pending'], queryFn: () => new Promise<number>(() => undefined) });
    mount(client);
    await advance(10_500);
    expect(reads.started).toBe(0);
  });

  it('does not open on idle while the first screen is still loading', async () => {
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => window.setTimeout(callback, 0));
    vi.stubGlobal('cancelIdleCallback', (id: number) => window.clearTimeout(id));
    try {
      mount(new QueryClient(), <><h1>Opening screen</h1><div data-first-content="pending" data-testid="pending">Loading</div></>);
      await advance(4500);
      expect(reads.started).toBe(0);
      act(() => screen.getByTestId('pending').setAttribute('data-first-content', 'ready'));
      await advance(50);
      expect(reads.started).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a slow route chunk cannot release deferred work before its first screen mounts', async () => {
    mount(new QueryClient(), <div role="status" data-loading-feedback="route">Loading…</div>);
    await advance(10500);
    expect(reads.started).toBe(0);
    const main = screen.getByRole('main');
    main.innerHTML = '<h1>Home</h1><section data-first-content="pending">Loading figures</section>';
    await advance(50);
    expect(reads.started).toBe(0);
    main.querySelector('section')!.dataset.firstContent = 'ready';
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it('opens after one quiet second when a waiting section keeps its own loading status forever', async () => {
    mount(new QueryClient(), <><h1>Work order</h1><p role="status">Loading…</p></>);
    await advance(900);
    expect(reads.started).toBe(0);
    await advance(200);
    expect(reads.started).toBe(2);
  });

  it('opens after one quiet second on a settled error state with no visible heading', async () => {
    // StockTransferDetail and StockDocumentDetail render ListState's error without a page heading.
    mount(new QueryClient(), <div role="alert">The transfer could not be read. <button type="button">Retry</button></div>);
    await advance(900);
    expect(reads.started).toBe(0);
    await advance(200);
    expect(reads.started).toBe(2);
  });

  it('opens after one quiet second on a settled empty state with no visible heading', async () => {
    // StockTransferDetail's not-found state is an empty ListState with no page heading and no marker.
    mount(new QueryClient(), <section data-testid="empty">No transfer found.</section>);
    await advance(900);
    expect(reads.started).toBe(0);
    await advance(200);
    expect(reads.started).toBe(2);
  });

  it('starts the quiet second again when a read runs in between', async () => {
    const client = new QueryClient();
    mount(client, <><h1>Work order</h1><p role="status">Loading…</p></>);
    await advance(700);
    let finish = (_: number) => {};
    act(() => { void client.fetchQuery({ queryKey: ['chained'], queryFn: () => new Promise<number>((resolve) => { finish = resolve; }) }); });
    await advance(2000);
    expect(reads.started).toBe(0);
    await act(async () => { finish(1); });
    await advance(900);
    expect(reads.started).toBe(0);
    await advance(200);
    expect(reads.started).toBe(2);
  });

  it('keeps a no-heading screen closed past the ceiling while its opening read is still pending', async () => {
    const client = new QueryClient();
    void client.fetchQuery({ queryKey: ['no-heading-pending'], queryFn: () => new Promise<number>(() => undefined) });
    mount(client, <div role="alert">The transfer could not be read.</div>);
    await advance(10_500);
    expect(reads.started).toBe(0);
  });

  it('holds a marked error screen past the ceiling and opens when its retry shows the result', async () => {
    // StockTransferSend marks its settings error: only a ready marker releases a marked screen.
    mount(new QueryClient(), <><h1>Send stock</h1><section data-testid="settings" data-first-content="error">Settings could not be read. <button type="button">Retry</button></section></>);
    await advance(10_500);
    expect(reads.started).toBe(0);
    const settings = screen.getByTestId('settings');
    act(() => { settings.dataset.firstContent = 'ready'; settings.textContent = 'Transfer form'; });
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it('opens a no-heading screen that mounts after the ceiling fired during a slow route import', async () => {
    mount(new QueryClient(), <div role="status" data-loading-feedback="route">Loading…</div>);
    await advance(10_500);
    expect(reads.started).toBe(0);
    const main = screen.getByRole('main');
    main.innerHTML = '<div role="alert">The document could not be read. <button type="button">Retry</button></div>';
    await advance(50);
    expect(reads.started).toBe(2);
  });

  it('a bare render (no gate provider) is unchanged: reads start at once', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider value={auth}>
          <ImpersonationProvider realRole="Admin" demoEligibility="eligible"><ApprovalsNavCount /></ImpersonationProvider>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );
    expect(reads.started).toBe(1);
  });
});
