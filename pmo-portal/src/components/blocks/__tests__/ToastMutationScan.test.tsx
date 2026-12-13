import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import { Drawer } from '@/src/components/templates/Drawer';
import { ToastProvider } from '@/src/components/blocks/Toast';

afterEach(() => vi.restoreAllMocks());

describe('toast placement does not scan the whole document for unrelated changes', () => {
  it('no overlay open: adding ordinary nodes triggers no [aria-modal] scan; opening a modal still moves the stack', async () => {
    const Host: React.FC<{ open: boolean }> = ({ open }) => (
      <ToastProvider>
        <Drawer open={open} title="Claim" onClose={() => undefined}><div /></Drawer>
      </ToastProvider>
    );
    const view = render(<Host open={false} />);
    const toast = document.querySelector<HTMLElement>('[data-toast-container]')!;
    const scan = vi.spyOn(document, 'querySelectorAll');
    const nodes: HTMLDivElement[] = [];
    await act(async () => {
      for (let i = 0; i < 20; i += 1) {
        const node = document.createElement('div');
        nodes.push(node);
        document.body.append(node);
      }
      await Promise.resolve();
    });
    expect(scan.mock.calls.filter(([selector]) => selector.includes('aria-modal'))).toHaveLength(0);
    await act(async () => { nodes.forEach((node) => node.remove()); await Promise.resolve(); });
    expect(scan.mock.calls.filter(([selector]) => selector.includes('aria-modal'))).toHaveLength(0);

    view.rerender(<Host open />);
    await waitFor(() => expect(toast).toHaveAttribute('data-overlay-drawer', 'true'));
    view.rerender(<Host open={false} />);
    await waitFor(() => expect(toast).toHaveAttribute('data-dialog-open', 'false'));
  });

  it('does not rescan all overlays for unrelated page changes while a drawer is open', async () => {
    render(<ToastProvider><Drawer open title="Claim" onClose={() => undefined}><div /></Drawer></ToastProvider>);
    const toast = document.querySelector<HTMLElement>('[data-toast-container]')!;
    await waitFor(() => expect(toast).toHaveAttribute('data-overlay-drawer', 'true'));
    const scan = vi.spyOn(document, 'querySelectorAll');
    const node = document.createElement('div');
    await act(async () => { document.body.append(node); await Promise.resolve(); });
    await act(async () => { node.remove(); await Promise.resolve(); });
    expect(scan.mock.calls.filter(([selector]) => selector.includes('aria-modal'))).toHaveLength(0);
    expect(toast).toHaveAttribute('data-overlay-drawer', 'true');
  });

  it('still remeasures when content inside the open drawer header changes', async () => {
    render(<ToastProvider><Drawer open title="Claim" onClose={() => undefined}><div /></Drawer></ToastProvider>);
    const toast = document.querySelector<HTMLElement>('[data-toast-container]')!;
    await waitFor(() => expect(toast).toHaveAttribute('data-overlay-drawer', 'true'));
    const header = document.querySelector<HTMLElement>('[data-drawer-header]')!;
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({ bottom: 100 } as DOMRect);
    await act(async () => { header.append(document.createElement('span')); await Promise.resolve(); });
    await waitFor(() => expect(toast.style.getPropertyValue('--toast-top-inset')).toBe('112px'));
  });
});
