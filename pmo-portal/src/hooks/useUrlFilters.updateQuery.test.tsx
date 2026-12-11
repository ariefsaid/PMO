import React, { useEffect, useRef } from 'react';
import { render, screen, act } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createMemoryRouter, RouterProvider, useSearchParams } from 'react-router';
import { useUpdateQuery } from './useUrlFilters';

// 1201: the list page's arbitrary-key query writer (the page's `updateQuery`) used to build its
// next URL from the render's captured `location.search`. React applies router commits as
// transitions, so between a foreign writer committing `?open=` (a Procurement row click's side
// panel) and React re-rendering, that captured copy still read the older search — the next
// updateQuery call navigated from it and silently dropped `?open=`. The writer must derive from
// the data router's LIVE committed location at call time.
type Writer = (updates: Record<string, string | null>) => void;

const Host = ({ onWriter }: { onWriter: (write: Writer) => void }) => {
  const updateQuery = useUpdateQuery();
  const [, setSearchParams] = useSearchParams();
  // Hold the identity the page would hold from an earlier render: the stale closure.
  const stale = useRef<Writer>(updateQuery);
  useEffect(() => {
    onWriter(stale.current);
  }, [onWriter]);
  return (
    <>
      {/* Mirrors ProcurementBlock.setSelected exactly: functional setSearchParams, replace. */}
      <button
        type="button"
        onClick={() => setSearchParams((current) => {
          const next = new URLSearchParams(current);
          next.set('open', 'pc1');
          return next;
        }, { replace: true })}
      >
        open row
      </button>
      <button type="button" onClick={() => stale.current({ tab: 'needs-you' })}>
        stale writer
      </button>
    </>
  );
};

const mount = (onWriter: (write: Writer) => void) => {
  const router = createMemoryRouter(
    [{ path: '/*', element: <Host onWriter={onWriter} /> }],
    { initialEntries: ['/procurement?view=table'] },
  );
  render(<RouterProvider router={router} />);
  return router;
};

it('keeps a foreign ?open= the router already committed when a stale-closure writer fires', async () => {
  const writerRef = refWriter();
  const router = mount(writerRef.capture);

  // The row click's write commits: the address now carries ?open=.
  await act(async () => {
    screen.getByRole('button', { name: 'open row' }).click();
  });
  expect(router.state.location.pathname + router.state.location.search).toBe('/procurement?view=table&open=pc1');

  // The stale writer fires afterwards — in production this is any captured-copy call between the
  // commit and React's (transition-deferred) re-render, e.g. a tab or view change handler.
  await act(async () => {
    writerRef.get()({ tab: 'needs-you' });
  });

  // The writer must compose onto the live address, not its stale captured copy.
  expect(router.state.location.pathname + router.state.location.search).toBe('/procurement?view=table&open=pc1&tab=needs-you');
});

it('writes its own keys from the committed address when nothing else raced', async () => {
  const writerRef = refWriter();
  const router = mount(writerRef.capture);
  await act(async () => {
    writerRef.get()({ tab: 'needs-you', q: null });
  });
  expect(router.state.location.pathname + router.state.location.search).toBe('/procurement?view=table&tab=needs-you');
});

function refWriter() {
  const holder: { write?: Writer } = {};
  return {
    capture: (write: Writer) => { holder.write = write; },
    get: () => {
      expect(holder.write, 'Host never handed over the writer').toBeDefined();
      return holder.write as Writer;
    },
  };
}
