import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RowMenu } from '../RowMenu';

const items = [{ label: 'Comments', onClick: vi.fn() }];

describe('RowMenu reason (#3845)', () => {
  it('says at the foot why the menu holds fewer actions', async () => {
    render(<RowMenu items={items} reason="Edit is for tasks you created." />);
    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveAccessibleDescription('Edit is for tasks you created.');
    expect(menu.lastElementChild).toHaveTextContent('Edit is for tasks you created.');
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
  });

  it('says nothing when no reason is given', async () => {
    render(<RowMenu items={items} />);
    await userEvent.click(screen.getByRole('button', { name: 'Row actions' }));
    expect(await screen.findByRole('menu')).not.toHaveAttribute('aria-describedby');
  });
});
