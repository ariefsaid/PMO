import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecordSectionPicker } from '../RecordSectionPicker';

const items = [
  { value: 'overview', label: 'Ikhtisar' },
  { value: 'tasks', label: 'Tugas', count: 7 },
  { value: 'documents', label: 'Dokumen', count: 0 },
];
const position = (index: number, total: number) => `${index} dari ${total}`;

function setup(value = 'tasks') {
  const onChange = vi.fn();
  render(<RecordSectionPicker items={items} value={value} onChange={onChange} title="Bagian proyek" position={position} id="p-tab-tasks" />);
  return onChange;
}

describe('RecordSectionPicker', () => {
  it('shows the current section, its position and a dialog-opening button with that id', () => {
    setup();
    const button = screen.getByRole('button', { name: /Tugas/ });
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute('id', 'p-tab-tasks');
    expect(button).toHaveTextContent('2 dari 3');
  });

  it('lists every section with its count, marks the current one, and closes on choice', async () => {
    const user = userEvent.setup();
    const onChange = setup();
    await user.click(screen.getByRole('button', { name: /Tugas/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Bagian proyek' });
    const rows = within(dialog).getAllByRole('button').filter((b) => b.textContent !== '' && !/close|tutup/i.test(b.getAttribute('aria-label') ?? ''));
    expect(rows.map((r) => r.textContent)).toEqual(['Ikhtisar', 'Tugas7', 'Dokumen0']);
    expect(within(dialog).getByRole('button', { name: /Tugas/ })).toHaveAttribute('aria-current', 'page');
    expect(within(dialog).getByRole('button', { name: /Ikhtisar/ })).not.toHaveAttribute('aria-current');
    await user.click(within(dialog).getByRole('button', { name: /Dokumen/ }));
    expect(onChange).toHaveBeenCalledWith('documents');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
