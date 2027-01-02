import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextLink } from './TextLink';

afterEach(cleanup);

describe('TextLink', () => {
  it('opens a page with a native link', () => {
    render(<MemoryRouter><TextLink to="/expenses/1" title="Site advance">Settles an advance</TextLink></MemoryRouter>);
    const link = screen.getByRole('link', { name: 'Settles an advance' });
    expect(link).toHaveAttribute('href', '/expenses/1');
    expect(link).toHaveAttribute('title', 'Site advance');
    expect(link.className).toBe('text-primary-text hover:underline');
  });

  it('runs an action with a button that submits no form', () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(<form onSubmit={onSubmit}><TextLink onClick={onClick} aria-expanded={false} aria-label="Show all records">Show all</TextLink></form>);
    const button = screen.getByRole('button', { name: 'Show all records', expanded: false });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('adds the size, spacing and touch height of the caller and keeps its own colour', () => {
    render(<TextLink onClick={() => {}} className="min-h-11 text-left text-control">Show list</TextLink>);
    expect(screen.getByRole('button').className.split(' ').sort()).toEqual(['hover:underline', 'min-h-11', 'text-control', 'text-left', 'text-primary-text']);
  });
});
