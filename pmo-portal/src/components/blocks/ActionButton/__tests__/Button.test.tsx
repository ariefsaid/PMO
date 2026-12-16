import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from '..';
import { buttonClasses } from '../buttonClasses';

afterEach(() => vi.restoreAllMocks());

describe('Button', () => {

  it('gives a navigation link the shared outline action treatment', () => {
    render(<a href="/settings" className={buttonClasses('outline')}>Settings</a>);
    const link = screen.getByRole('link', { name: 'Settings' });
    expect(link).toHaveAttribute('href', '/settings');
    expect(link).toHaveClass('touch-target');
  });

  it('keeps a compact outline navigation action as a link', () => {
    render(<a href="/integrations" className={buttonClasses('outline', 'sm')}>My integrations</a>);
    expect(screen.getByRole('link', { name: 'My integrations' })).toHaveAttribute('href', '/integrations');
    expect(screen.getByRole('link', { name: 'My integrations' })).toHaveClass('touch-target');
  });

  it('activates a compact outline action from the keyboard', async () => {
    const onClick = vi.fn();
    render(<Button variant="outline" size="sm" onClick={onClick}>Re-open for correction</Button>);
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Re-open for correction' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('disabled is non-interactive and carries the disabled affordance', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        x
      </Button>
    );
    const btn = screen.getByRole('button');
    expect(btn).toBeDisabled();
    // The library button dims a disabled control and ignores pointer events.
    expect(btn.className).toContain('disabled:pointer-events-none');
    expect(btn.className).toContain('disabled:opacity-50');
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('loading shows a spinner, sets aria-busy, and is disabled', () => {
    render(<Button loading>Save</Button>);
    const btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-busy', 'true');
    expect(btn).toBeDisabled();
    expect(screen.getByTestId('button-spinner')).toBeInTheDocument();
  });

  it('icon-only without an aria-label warns in the console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Button iconOnly>{undefined}</Button>);
    expect(warn).toHaveBeenCalled();
  });

  it('icon-only with aria-label does not warn and exposes the label', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Button iconOnly aria-label="Refresh" />);
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument();
    expect(warn).not.toHaveBeenCalled();
  });
});
