import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, Link, useNavigate } from 'react-router';
import { clearRowReturn, ROW_RETURN_MAX_AGE_MS, ROW_RETURN_STATE_KEY, useQueueBack, useRowReturn } from './useRowReturn';

const auth = { userId: 'u1', orgId: 'org1', role: 'Admin' };
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: auth.userId, org_id: auth.orgId } }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: auth.role, effectiveRole: auth.role }),
}));

const rafQueue: FrameRequestCallback[] = [];
beforeEach(() => {
  clearRowReturn();
  Object.assign(auth, { userId: 'u1', orgId: 'org1', role: 'Admin' });
  rafQueue.length = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => rafQueue.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const flush = () => act(() => { rafQueue.splice(0).forEach((cb) => cb(0)); });

function List({ ids, ready = true, onRestore, scope = 'a' }: { ids: string[]; ready?: boolean; onRestore?: (d?: string) => void; scope?: string }) {
  const { panelRef, remember } = useRowReturn({ scope, rowIds: ids, ready, onRestore });
  return (
    <section ref={panelRef}>
      {ids.map((id) => (
        <div key={id} data-return-row={id}>
          <Link to={`/claims/${id}`} data-return-open="record" onClick={(e) => remember(e, id, 'record', 'open')}>
            record {id}
          </Link>
        </div>
      ))}
    </section>
  );
}
function Detail() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>back</button>;
}
const app = (props: React.ComponentProps<typeof List>) => (
  <MemoryRouter initialEntries={['/approvals?scope=all']}>
    <Routes>
      <Route path="/approvals" element={<List {...props} />} />
      <Route path="/claims/:id" element={<Detail />} />
    </Routes>
  </MemoryRouter>
);
const goAndBack = () => {
  fireEvent.click(screen.getByText('record c3'));
  fireEvent.click(screen.getByText('back'));
};

describe('useRowReturn', () => {
  it('focuses the control that opened the record and scrolls its row into view on Back', () => {
    const onRestore = vi.fn();
    render(app({ ids: ['c1', 'c2', 'c3'], onRestore }));
    goAndBack();
    flush();
    expect(document.activeElement).toBe(screen.getByText('record c3'));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(onRestore).toHaveBeenCalledWith('open');
  });

  it('restores nothing when the row left the viewer queue while away', () => {
    const { rerender } = render(app({ ids: ['c1', 'c2', 'c3'] }));
    fireEvent.click(screen.getByText('record c3'));
    fireEvent.click(screen.getByText('back'));
    rerender(app({ ids: ['c1', 'c2'] }));
    flush();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });

  it('restores nothing for another user, organisation or role', () => {
    for (const change of [{ userId: 'u2' }, { orgId: 'org2' }, { role: 'Engineer' }]) {
      clearRowReturn();
      const view = render(app({ ids: ['c3'] }));
      fireEvent.click(screen.getByText('record c3'));
      Object.assign(auth, change);
      fireEvent.click(screen.getByText('back'));
      flush();
      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
      Object.assign(auth, { userId: 'u1', orgId: 'org1', role: 'Admin' });
      view.unmount();
    }
  });

  it('forgets a place older than ten minutes', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    render(app({ ids: ['c3'] }));
    fireEvent.click(screen.getByText('record c3'));
    vi.setSystemTime(Date.now() + ROW_RETURN_MAX_AGE_MS + 1);
    fireEvent.click(screen.getByText('back'));
    flush();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('waits for the rows to settle and ignores a modified click', () => {
    render(app({ ids: ['c3'], ready: false }));
    fireEvent.click(screen.getByText('record c3'), { ctrlKey: true });
    expect(rafQueue).toHaveLength(0);
    fireEvent.click(screen.getByText('record c3'));
    fireEvent.click(screen.getByText('back'));
    flush();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('#3566 keeps the place when the list draws again while the record is still opening', () => {
    const stay = { pathname: '/approvals', search: '?scope=all' };
    function SlowRecord({ ids }: { ids: string[] }) {
      const { panelRef, remember } = useRowReturn({ scope: 'a', rowIds: ids, ready: true });
      return (
        <section ref={panelRef} data-testid={ids.join()}>
          {ids.map((id) => (
            <div key={id} data-return-row={id}>
              {/* The route has not changed yet: its page is still loading. */}
              <Link to={stay} data-return-open="record" onClick={(e) => { e.preventDefault(); remember(e, id, 'record'); }}>record {id}</Link>
            </div>
          ))}
        </section>
      );
    }
    const page = (ids: string[], shown = true) => (
      <MemoryRouter initialEntries={['/approvals?scope=all']}>{shown && <SlowRecord ids={ids} />}</MemoryRouter>
    );
    const { rerender } = render(page(['c1', 'c3']));
    fireEvent.click(screen.getByText('record c3'));
    rerender(page(['c1', 'c2', 'c3']));
    flush();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    rerender(page([], false));
    rerender(page(['c1', 'c2', 'c3']));
    flush();
    expect(document.activeElement).toBe(screen.getByText('record c3'));
  });

  describe('an opener that appears after its row', () => {
    const observed: MutationCallback[] = [];
    function Late({ shown }: { shown: boolean }) {
      const { panelRef, remember } = useRowReturn({ scope: 'a', rowIds: ['c1'], ready: true });
      return (
        <section ref={panelRef}>
          <div data-return-row="c1">
            {shown && <Link to="/claims/c1" data-return-open="record" onClick={(e) => remember(e, 'c1', 'record')}>record c1</Link>}
          </div>
        </section>
      );
    }
    let setShown: (shown: boolean) => void;
    function Host() { const [shown, set] = React.useState(true); setShown = set; return <Routes><Route path="/approvals" element={<Late shown={shown} />} /><Route path="/claims/:id" element={<Detail />} /></Routes>; }
    const comeBack = () => {
      observed.length = 0;
      vi.stubGlobal('MutationObserver', class { constructor(cb: MutationCallback) { observed.push(cb); } observe() {} disconnect() {} });
      render(<MemoryRouter initialEntries={['/approvals']}><Host /></MemoryRouter>);
      fireEvent.click(screen.getByText('record c1'));
      act(() => setShown(false));
      fireEvent.click(screen.getByText('back'));
      flush();
    };
    const appear = () => { act(() => setShown(true)); act(() => observed.forEach((cb) => cb([], {} as MutationObserver))); };

    it('gets the focus when it appears', () => {
      comeBack();
      appear();
      expect(document.activeElement).toBe(screen.getByText('record c1'));
    });

    it('does not take the focus from a person who has started to do something else', () => {
      comeBack();
      fireEvent.keyDown(document.body, { key: 'Tab' });
      appear();
      expect(document.activeElement).toBe(document.body);
    });
  });

  describe('two lists on one history entry', () => {
    // The other list mounts first and never holds the remembered row.
    const Both = ({ other, mine }: { other: string[]; mine: string[] }) => (
      <>
        <List scope="other" ids={other} />
        <List scope="a" ids={mine} />
      </>
    );
    const twoLists = (other: string[], mine: string[]) => (
      <MemoryRouter initialEntries={['/approvals?scope=all']}>
        <Routes>
          <Route path="/approvals" element={<Both other={other} mine={mine} />} />
          <Route path="/claims/:id" element={<Detail />} />
        </Routes>
      </MemoryRouter>
    );

    it('the first list leaves the place alone and the owning list restores its opener', () => {
      render(twoLists(['x1'], ['c1', 'c3']));
      fireEvent.click(screen.getByText('record c3'));
      fireEvent.click(screen.getByText('back'));
      flush();
      expect(document.activeElement).toBe(screen.getByText('record c3'));
    });

    it('the owning list still drops a row that was removed, and the other list focuses nothing', () => {
      const { rerender } = render(twoLists(['x1'], ['c1', 'c3']));
      fireEvent.click(screen.getByText('record c3'));
      fireEvent.click(screen.getByText('back'));
      rerender(twoLists(['x1'], ['c1']));
      flush();
      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(document.body);
    });
  });
});

describe('useQueueBack', () => {
  afterEach(() => vi.restoreAllMocks());
  const Page = ({ fallback }: { fallback: () => void }) => { const back = useQueueBack(fallback); return <button onClick={back}>go back</button>; };
  const at = (here: number | null, entries: Array<string | { pathname: string; state?: unknown }>, fallback = vi.fn()) => {
    vi.spyOn(window.history, 'state', 'get').mockReturnValue(here === null ? null : { idx: here });
    render(
      <MemoryRouter initialEntries={entries as never} initialIndex={entries.length - 1}>
        <Routes>
          <Route path="/queue" element={<p>the queue</p>} />
          <Route path="/rec/*" element={<Page fallback={fallback} />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('go back'));
    return fallback;
  };
  const from = (idx: number | null) => ({ [ROW_RETURN_STATE_KEY]: { idx } });

  it('steps over entries a tab pushed and lands on the queue entry, not before it', () => {
    const fallback = at(3, ['/queue', { pathname: '/rec/1', state: from(0) }, { pathname: '/rec/1/a', state: from(0) }, { pathname: '/rec/1/b', state: from(0) }]);
    expect(screen.getByText('the queue')).toBeInTheDocument();
    expect(fallback).not.toHaveBeenCalled();
  });

  it('goes back one step when the page was opened straight from the queue', () => {
    at(1, ['/queue', { pathname: '/rec/1', state: from(0) }]);
    expect(screen.getByText('the queue')).toBeInTheDocument();
  });

  it('goes back one step when the history index is unknown', () => {
    at(null, ['/queue', { pathname: '/rec/1', state: from(null) }]);
    expect(screen.getByText('the queue')).toBeInTheDocument();
  });

  it('uses the page fallback for a direct open, a deep link or a new tab (no queue state)', () => {
    const fallback = at(0, ['/rec/1']);
    expect(fallback).toHaveBeenCalledTimes(1);
  });
});
