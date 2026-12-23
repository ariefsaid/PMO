import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Combobox } from './Combobox';

describe('#3362 name first, then the code', () => {
  it('truncates only the name and keeps the code whole beside it', () => {
    render(
      <Combobox label="Item" value="i1" onChange={() => {}} loadOptions={() => Promise.resolve([])}
        selectedOption={{ value: 'i1', label: 'A very long item name that cannot fit in the box', sub: 'CAB-0042', inlineSub: true }} />,
    );
    const trigger = screen.getByRole('combobox', { name: 'Item' });
    const name = screen.getByText('A very long item name that cannot fit in the box');
    const code = screen.getByText(/CAB-0042/);
    expect(trigger).toContainElement(name);
    expect(name).toHaveClass('truncate');
    expect(code).toHaveClass('shrink-0');
    expect(code).not.toHaveClass('truncate');
    expect(code.textContent).toBe(' · CAB-0042');
  });
});
