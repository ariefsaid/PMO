import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SettingSlot } from './SettingSlot';

describe('SettingSlot', () => {
  it('can align a setting heading and its control in two columns', () => {
    render(<SettingSlot split><section><h2>Tax</h2><div><input aria-label="Tax" /></div></section></SettingSlot>);
    const row = screen.getByLabelText('Tax').closest('[data-slot=setting-row]');
    expect(row?.className).toContain('md:[&>div:last-child>section]:grid');
    expect(row).toHaveTextContent('Tax');
  });
});
