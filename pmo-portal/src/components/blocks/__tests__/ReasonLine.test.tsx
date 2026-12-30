import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ReasonLine } from '../ReasonLine';

describe('ReasonLine (#3845)', () => {
  it('says one sentence as a status, with no button', () => {
    render(<ReasonLine>Your role does not see costs.</ReasonLine>);
    expect(screen.getByRole('status')).toHaveTextContent('Your role does not see costs.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('can carry one link', () => {
    render(<MemoryRouter><ReasonLine link={{ label: 'Open settings', to: '/settings' }}>Not switched on.</ReasonLine></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Open settings' })).toHaveAttribute('href', '/settings');
  });

  it('closes when the person closes it', async () => {
    const onClose = vi.fn();
    render(<ReasonLine onClose={onClose}>It did not open.</ReasonLine>);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
