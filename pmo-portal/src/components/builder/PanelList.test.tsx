import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PanelSpec } from '@/src/lib/viewspec/types';
import { PanelList } from './PanelList';

const panel = (id: string): PanelSpec => ({
  id, primitive: 'DataTable', querySpec: { entity: 'companies', select: ['id'], limit: 10 }, props: {},
} as unknown as PanelSpec);

const Harness: React.FC = () => {
  const [panels, setPanels] = React.useState(['a', 'b', 'c'].map(panel));
  const swap = (from: number, to: number) => setPanels((all) => {
    const next = [...all];
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });
  return <PanelList panels={panels} onEdit={() => {}} onRemove={() => {}} onMoveUp={(i) => swap(i, i - 1)} onMoveDown={(i) => swap(i, i + 1)} />;
};

describe('PanelList keyboard reorder (#2084)', () => {
  it('focus stays with the moved panel, and goes to its other move button at the end of the list', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole('button', { name: 'Move panel 1 down' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Move panel 2 down' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Move panel 3 down' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move panel 3 up' })).toHaveFocus();
  });

  it('focus goes to move down when a panel reaches the start of the list', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole('button', { name: 'Move panel 2 up' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Move panel 1 up' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Move panel 1 down' })).toHaveFocus();
  });
});
