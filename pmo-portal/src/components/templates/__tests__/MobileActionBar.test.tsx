import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { MobileActionBar } from '../MobileActionBar';
import { ToastProvider, useToast } from '@/src/components/blocks/Toast';

class TestResizeObserver {
  static instances: TestResizeObserver[] = [];
  constructor(private readonly callback: ResizeObserverCallback) {
    TestResizeObserver.instances.push(this);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  trigger(target: Element) {
    this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
  }
}

const ToastTrigger: React.FC = () => {
  const { toast } = useToast();
  return <button onClick={() => toast('Needs attention', 'Review this item', 'warning')}>Show warning</button>;
};

describe('MobileActionBar #953', () => {
  const priorResizeObserver = Object.getOwnPropertyDescriptor(globalThis, 'ResizeObserver');

  beforeEach(() => {
    TestResizeObserver.instances = [];
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      value: TestResizeObserver,
    });
  });

  afterEach(() => {
    document.documentElement.style.removeProperty('--mobile-action-bar-height');
    if (priorResizeObserver) Object.defineProperty(globalThis, 'ResizeObserver', priorResizeObserver);
    else Reflect.deleteProperty(globalThis, 'ResizeObserver');
  });

  it('keeps a medium-breakpoint form action available in its shared dock', () => {
    const onSave = vi.fn();
    render(<MobileActionBar dock="medium" data-testid="form-actions"><button onClick={onSave}>Save draft</button></MobileActionBar>);
    const bar = screen.getByTestId('form-actions');
    expect(bar).toHaveClass('fixed', 'md:static');
    act(() => screen.getByRole('button', { name: 'Save draft' }).click());
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('provides both a small-screen dock and a phone-only action bar', () => {
    render(<><MobileActionBar dock="small" data-testid="small"><button>Approve</button></MobileActionBar><MobileActionBar dock="phone" data-testid="phone"><button>Return</button></MobileActionBar></>);
    expect(screen.getByTestId('small')).toHaveClass('fixed', 'sm:static');
    expect(screen.getByTestId('phone')).toHaveClass('fixed', 'sm:hidden');
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Return' })).toBeEnabled();
  });

  it('#953 keeps a shorter bar published when the tallest bar is hidden', () => {
    render(
      <>
        <MobileActionBar data-testid="short-bar" style={{ position: 'fixed' }}>Short</MobileActionBar>
        <MobileActionBar data-testid="tall-bar" style={{ position: 'fixed' }}>Tall</MobileActionBar>
      </>,
    );
    const shortBar = screen.getByTestId('short-bar');
    const tallBar = screen.getByTestId('tall-bar');
    vi.spyOn(shortBar, 'getBoundingClientRect').mockReturnValue({ height: 64 } as DOMRect);
    vi.spyOn(tallBar, 'getBoundingClientRect').mockReturnValue({ height: 88 } as DOMRect);

    act(() => {
      TestResizeObserver.instances[0].trigger(shortBar);
      TestResizeObserver.instances[1].trigger(tallBar);
    });
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('88px');

    vi.spyOn(tallBar, 'getBoundingClientRect').mockReturnValue({ height: 0 } as DOMRect);
    act(() => TestResizeObserver.instances[1].trigger(tallBar));
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('64px');
  });

  it('#953 republishes the remaining maximum when the tallest bar unmounts', () => {
    const view = render(
      <>
        <MobileActionBar data-testid="remaining-bar" style={{ position: 'fixed' }}>Remaining</MobileActionBar>
        <MobileActionBar data-testid="removed-bar" style={{ position: 'fixed' }}>Removed</MobileActionBar>
      </>,
    );
    const remainingBar = screen.getByTestId('remaining-bar');
    const removedBar = screen.getByTestId('removed-bar');
    vi.spyOn(remainingBar, 'getBoundingClientRect').mockReturnValue({ height: 64 } as DOMRect);
    vi.spyOn(removedBar, 'getBoundingClientRect').mockReturnValue({ height: 88 } as DOMRect);

    act(() => {
      TestResizeObserver.instances[0].trigger(remainingBar);
      TestResizeObserver.instances[1].trigger(removedBar);
    });
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('88px');

    view.rerender(<MobileActionBar data-testid="remaining-bar" style={{ position: 'fixed' }}>Remaining</MobileActionBar>);
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('64px');
  });

  it('#953 publishes the tallest active bar, offsets persistent toasts, tracks resizing, and clears on unmount', async () => {
    const view = render(
      <ToastProvider>
        <MobileActionBar data-testid="first-bar" style={{ position: 'fixed' }}>First action</MobileActionBar>
        <MobileActionBar data-testid="second-bar" style={{ position: 'fixed' }}>Second action</MobileActionBar>
        <ToastTrigger />
      </ToastProvider>,
    );
    const [first, second] = [screen.getByTestId('first-bar'), screen.getByTestId('second-bar')];
    const firstHeight = 64;
    let secondHeight = 88;
    vi.spyOn(first, 'getBoundingClientRect').mockImplementation(() => ({ height: firstHeight }) as DOMRect);
    vi.spyOn(second, 'getBoundingClientRect').mockImplementation(() => ({ height: secondHeight }) as DOMRect);

    act(() => {
      TestResizeObserver.instances[0].trigger(first);
      TestResizeObserver.instances[1].trigger(second);
    });
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('88px');

    act(() => screen.getByRole('button', { name: 'Show warning' }).click());
    // The stack clears the mobile action bar: its bottom offsets consume the bar-height var.
    await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).not.toBeNull());
    const toaster = document.querySelector<HTMLElement>('[data-sonner-toaster]')!;
    expect(toaster.style.getPropertyValue('--offset-bottom')).toContain('var(--mobile-action-bar-height, 0px)');
    expect(toaster.style.getPropertyValue('--mobile-offset-bottom')).toContain('var(--mobile-action-bar-height, 0px)');

    secondHeight = 112;
    act(() => TestResizeObserver.instances[1].trigger(second));
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('112px');

    view.unmount();
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('');
  });

  it('AC-SHELL-002 a bar that flows with the page (not docked) publishes no inset', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 64 } as DOMRect);
    const view = render(<MobileActionBar data-testid="flow-bar">Flows</MobileActionBar>);
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('');
    view.unmount();
    render(<MobileActionBar data-testid="docked-bar" style={{ position: 'fixed' }}>Docked</MobileActionBar>);
    expect(document.documentElement.style.getPropertyValue('--mobile-action-bar-height')).toBe('64px');
    rect.mockRestore();
  });
});
