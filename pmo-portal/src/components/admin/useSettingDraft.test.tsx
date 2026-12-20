import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Link, MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from './SettingsSave';
import { useSettingDraft } from './useSettingDraft';

function Scalar({ editable, save }: { editable: boolean; save: (value: string) => Promise<void> }) {
  const draft = useSettingDraft({ value: 'saved', editable, readFailed: false, busy: false, clearError: () => {}, save });
  return <label>Scalar<input value={draft.value} disabled={draft.disabled} onChange={(event) => draft.stage(event.target.value)} /></label>;
}

describe('scalar draft access changes', () => {
  it('can discard a dirty draft after access is lost', () => {
    const save = vi.fn();
    const view = (editable: boolean) => <SettingsSaveProvider><Scalar editable={editable} save={save} /><SettingsSaveAction /></SettingsSaveProvider>;
    const rendered = render(view(true));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view(false));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Scalar')).toHaveValue('saved');
    expect(save).not.toHaveBeenCalled();
  });
  it('holds navigation after access is lost until the user discards', () => {
    const save = vi.fn();
    const view = (editable: boolean) => <MemoryRouter><SettingsSaveProvider administration><Scalar editable={editable} save={save} /><SettingsSaveAction /><Link to="/elsewhere">Leave</Link></SettingsSaveProvider></MemoryRouter>;
    const rendered = render(view(true));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view(false));
    fireEvent.click(screen.getByRole('link', { name: 'Leave' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(save).not.toHaveBeenCalled();
  });
  it('keeps the draft guarded and resettable after access loss, and allows saving after restoration', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const view = (editable: boolean) => <SettingsSaveProvider><Scalar editable={editable} save={save} /><SettingsSaveAction /></SettingsSaveProvider>;
    const rendered = render(view(true));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view(false));
    expect(screen.getByLabelText('Scalar')).toHaveValue('draft');
    expect(screen.getByLabelText('Scalar')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    rendered.rerender(view(true));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('draft'));
  });
});
