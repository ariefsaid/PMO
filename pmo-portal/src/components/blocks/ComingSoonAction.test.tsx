import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ComingSoonAction } from './ComingSoonAction';

describe('ComingSoonAction', () => {
  it('keeps the future action disabled and records intent on its wrapper', () => {
    const onIntent = vi.fn();
    render(<ComingSoonAction title="Coming soon" onClick={onIntent}>Attach file</ComingSoonAction>);
    expect(screen.getByRole('button', { name: 'Attach file' })).toBeDisabled();
    fireEvent.click(screen.getByTitle('Coming soon'));
    expect(onIntent).toHaveBeenCalledOnce();
  });
});
