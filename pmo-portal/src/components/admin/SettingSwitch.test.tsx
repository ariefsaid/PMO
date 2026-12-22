import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SettingSwitch } from './SettingSwitch';

describe('SettingSwitch on the settings row', () => {
  it('with the control at the end, stacks the name over the control on a phone and splits label and control from the medium width', () => {
    render(<SettingSwitch label="Daily revenue" consequence="Shows rates." checked onChange={() => {}} controlPosition="end" />);
    const row = screen.getByRole('switch').closest('label') as HTMLElement;
    expect(row).toHaveClass('flex-col-reverse', 'md:grid');
    expect(row).not.toHaveClass('flex-row-reverse');
  });
  it('keeps the switch before the name when the control is at the start', () => {
    render(<SettingSwitch label="Daily revenue" checked onChange={() => {}} />);
    expect(screen.getByRole('switch').closest('label')).not.toHaveClass('flex-col-reverse');
  });
});
