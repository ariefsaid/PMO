import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FormBar } from '../FormBar';

const renderBar = (props: Partial<Parameters<typeof FormBar>[0]> = {}) =>
  render(
    <form onSubmit={(e) => e.preventDefault()}>
      <FormBar submitLabel="Receive 2 items" cancelLabel="Batal" onCancel={vi.fn()} {...props} />
    </form>,
  );

describe('FormBar', () => {
  it('shows the bar before any field is filled: ghost Cancel enabled, primary disabled, reason linked via aria-describedby', () => {
    renderBar({ reason: 'Pilih gudang dulu', disabled: true });
    const bar = screen.getByTestId('form-bar');
    const cancel = screen.getByRole('button', { name: 'Batal' });
    const primary = screen.getByRole('button', { name: 'Receive 2 items' });
    expect(bar).toContainElement(cancel);
    expect(bar).toContainElement(primary);
    expect(primary).toBeDisabled();
    expect(cancel).toBeEnabled();
    expect(cancel.className).toContain("hover:bg-muted");
    expect(cancel.className).not.toContain("bg-background");
    const reason = screen.getByTestId('form-bar-reason');
    expect(reason).toHaveTextContent('Pilih gudang dulu');
    expect(primary).toHaveAccessibleDescription('Pilih gudang dulu');
  });

  it('the primary drives the wrapping form and Cancel does not', () => {
    renderBar();
    expect(screen.getByRole('button', { name: 'Receive 2 items' })).toHaveAttribute('type', 'submit');
    expect(screen.getByRole('button', { name: 'Batal' })).toHaveAttribute('type', 'button');
  });

  it('no reason, no link: the ready bar shows nothing described and the primary enabled', () => {
    renderBar();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
    const primary = screen.getByRole('button', { name: 'Receive 2 items' });
    expect(primary).toBeEnabled();
    expect(primary).not.toHaveAccessibleDescription();
  });

  it('a pending save shows the spinner, keeps the label and disables both buttons with no reason', () => {
    renderBar({ loading: true });
    const primary = screen.getByRole('button', { name: 'Receive 2 items' });
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument();
    expect(primary).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Batal' })).toBeDisabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();
  });

  it('a reason beside an ENABLED primary is still announced (the next step, not a block)', () => {
    renderBar({ reason: 'Choose an item first' });
    expect(screen.getByRole('button', { name: 'Receive 2 items' })).toBeEnabled();
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose an item first');
  });

  it('the bar rides the shared mobile dock so it shows from the first paint at every width', () => {
    renderBar({ reason: 'Pilih gudang dulu', disabled: true });
    const bar = screen.getByTestId('form-bar');
    expect(bar).toHaveAttribute('data-mobile-action-bar');
    // dock="small": the phone row is one column with the reason above the buttons, buttons 44 px.
    expect(bar.className).toContain('fixed');
    expect(bar.textContent).toContain('Pilih gudang dulu');
  });

  it('docks to the window foot on every width, also on a short form: fixed from a phone up, over the card ground with a top border', () => {
    renderBar();
    const cls = screen.getByTestId('form-bar').className;
    expect(cls).toContain('fixed');
    expect(cls).toContain('bottom-0');
    expect(cls).toContain('sm:border-t');
    expect(cls).toContain('bg-card');
    expect(cls).not.toContain('sm:static');
    expect(cls).not.toContain('sm:sticky');
    expect(cls).not.toContain('sm:bg-transparent');
  });

  it('spans only the content area beside the sidebar, so it never covers the navigation', () => {
    const real = Element.prototype.getBoundingClientRect;
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.tagName === 'MAIN' ? ({ left: 240, right: 1255, top: 0, bottom: 0, width: 1015, height: 0, x: 240, y: 0, toJSON: () => ({}) } as DOMRect) : real.call(this);
    });
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(700);
    render(
      <main>
        <form onSubmit={(e) => e.preventDefault()}>
          <FormBar submitLabel="Terima 2 barang" cancelLabel="Batal" onCancel={vi.fn()} />
        </form>
      </main>,
    );
    const bar = screen.getByTestId('form-bar');
    expect(bar.style.getPropertyValue('--form-bar-left')).toBe('240px');
    expect(bar.style.getPropertyValue('--form-bar-right')).toBe(`${window.innerWidth - 940}px`);
    spy.mockRestore();
    width.mockRestore();
  });

  it('card placement: the bar is the foot of its card, sticky to the window foot while the card is taller than the screen', () => {
    renderBar({ placement: 'card' });
    const cls = screen.getByTestId('form-bar').className;
    expect(cls).toContain('sticky');
    expect(cls).toContain('bottom-0');
    expect(cls).toContain('bg-card');
    expect(cls).toContain('border-t');
    expect(cls).not.toContain('fixed');
  });

  it('on a phone Batal and the primary share one row, the primary wider', () => {
    renderBar({ reason: 'Pilih gudang dulu', disabled: true });
    const cancel = screen.getByRole('button', { name: 'Batal' });
    const primary = screen.getByRole('button', { name: 'Receive 2 items' });
    expect(cancel.parentElement!.className).toContain('max-sm:w-full');
    expect(cancel.className).toContain('max-sm:flex-1');
    expect(primary.className).toContain('max-sm:flex-[2]');
  });
});
