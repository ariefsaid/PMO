import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ChoiceGroup } from './stepParts';
import { draw } from './testWrap';

const Choice: React.FC<{ disabled?: boolean; error?: string }> = ({ disabled, error }) => {
  const [value, setValue] = useState<'a' | 'b' | null>(null);
  return <ChoiceGroup label="Withheld tax" required value={value} onChange={setValue} disabled={disabled} helper="Supplier rate" error={error} options={[{ value: 'a', label: 'None' }, { value: 'b', label: 'PPh 23' }]} />;
};

describe('ChoiceGroup', () => {
  it('is one named, required toggle group with its helper and its error', () => {
    draw(<Choice error="Choose one" />);
    const group = screen.getByRole('radiogroup', { name: /^Withheld tax/ });
    expect(group).toHaveAttribute('data-slot', 'toggle-group');
    expect(group).toBeRequired();
    expect(group).toHaveAccessibleDescription(/Supplier rate.*Choose one/);
  });
  it('starts with no choice, and the pointer and the arrow keys choose', async () => {
    draw(<Choice />);
    const [none, pph] = screen.getAllByRole('radio');
    expect(none).not.toBeChecked();
    expect(pph).not.toBeChecked();
    await userEvent.click(none);
    expect(none).toBeChecked();
    await userEvent.keyboard('{ArrowRight}');
    expect(pph).toBeChecked();
  });
  it('fills the width of a phone with buttons of 44 pixels', () => {
    draw(<Choice />);
    expect(screen.getByRole('radiogroup')).toHaveClass('max-sm:w-full');
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveClass('max-sm:h-11', 'max-sm:flex-1');
  });
  it('takes no choice while it is inactive', async () => {
    draw(<Choice disabled />);
    await userEvent.click(screen.getByRole('radio', { name: 'None' }));
    expect(screen.getByRole('radio', { name: 'None' })).not.toBeChecked();
  });
});
