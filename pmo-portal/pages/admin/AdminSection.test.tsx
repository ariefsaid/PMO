import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AdminSection } from './SettingSlot';

describe('AdminSection', () => {
  it('heads its card Settings, not the page title, and keeps its description and anchor', () => {
    render(<AdminSection id="projects-site" title="Daily site reports" description="Manage daily site report settings."><p>rows</p></AdminSection>);
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Daily site reports' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Daily site reports' })).toBeInTheDocument();
    expect(screen.getByText('Manage daily site report settings.')).toBeInTheDocument();
    expect(document.getElementById('projects-site')).toHaveAttribute('data-settings-group');
  });

  it('mounts the settings when the group is first shown and keeps an unsaved edit after another group opens', () => {
    const group = (hidden: boolean) => <AdminSection id="projects-site" title="Daily site reports" hidden={hidden}><input aria-label="Target" /></AdminSection>;
    const { rerender } = render(group(true));
    expect(document.getElementById('projects-site')).not.toBeNull();
    expect(screen.queryByLabelText('Target')).toBeNull();
    rerender(group(false));
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '90' } });
    rerender(group(true));
    rerender(group(false));
    expect(screen.getByLabelText('Target')).toHaveValue('90');
  });
});
