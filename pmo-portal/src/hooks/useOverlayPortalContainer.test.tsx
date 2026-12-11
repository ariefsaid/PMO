import { createRef } from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useOverlayPortalContainer } from './useOverlayPortalContainer';

/** A root element with the hook on it; `read()` is the container of the last render. */
function mount(withDialog: boolean) {
  const rootRef = createRef<HTMLDivElement>();
  let container: HTMLElement | undefined;
  const Probe = () => {
    container = useOverlayPortalContainer(rootRef);
    return <div ref={rootRef} data-testid="root" />;
  };
  const view = withDialog ? render(<div role="dialog"><Probe /></div>) : render(<Probe />);
  return { read: () => container, root: view.getByTestId('root') };
}

describe('useOverlayPortalContainer', () => {
  it('gives the dialog that owns the element, so a portal inside it stays reachable', () => {
    const { read, root } = mount(true);
    expect(read()).toBe(root.closest('[role="dialog"]'));
  });

  it('gives undefined outside a dialog', () => {
    expect(mount(false).read()).toBeUndefined();
  });
});
