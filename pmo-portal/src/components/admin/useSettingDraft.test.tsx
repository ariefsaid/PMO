import { useContext } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Link, MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from './SettingsSave';
import { SettingsSaveContext } from './settingsSaveContext';
import { useSettingDraft } from './useSettingDraft';

function Scalar({ value, editable, readFailed = false, save }: { value?: string | undefined; editable: boolean; readFailed?: boolean; save: (value: string) => Promise<void> }) {
  const draft = useSettingDraft({ value, editable, readFailed, busy: false, clearError: () => {}, save });
  return <label>Scalar<input value={draft.value ?? ''} disabled={draft.disabled} onChange={(event) => draft.stage(event.target.value)} /></label>;
}

function CaptureSave({ onSave }: { onSave: (fn: (() => Promise<unknown>) | undefined) => void }) {
  const ctx = useContext(SettingsSaveContext);
  onSave(ctx ? [...ctx.entries.values()][0]?.save : undefined);
  return null;
}

describe('scalar draft access changes', () => {
  it('can discard a dirty draft after access is lost', () => {
    const save = vi.fn();
    const view = (editable: boolean) => <SettingsSaveProvider><Scalar value="saved" editable={editable} save={save} /><SettingsSaveAction /></SettingsSaveProvider>;
    const rendered = render(view(true));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view(false));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Scalar')).toHaveValue('saved');
    expect(save).not.toHaveBeenCalled();
  });
  it('holds navigation after access is lost until the user discards', () => {
    const save = vi.fn();
    const view = (editable: boolean) => <MemoryRouter><SettingsSaveProvider administration><Scalar value="saved" editable={editable} save={save} /><SettingsSaveAction /><Link to="/elsewhere">Leave</Link></SettingsSaveProvider></MemoryRouter>;
    const rendered = render(view(true));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view(false));
    fireEvent.click(screen.getByRole('link', { name: 'Leave' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(save).not.toHaveBeenCalled();
  });
  it('keeps the draft guarded and resettable after access loss, shows saved value while restricted, and allows saving after restoration', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const view = (editable: boolean) => <SettingsSaveProvider><Scalar value="saved" editable={editable} save={save} /><SettingsSaveAction /></SettingsSaveProvider>;
    const rendered = render(view(true));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view(false));
    expect(screen.getByLabelText('Scalar')).toHaveValue('saved');
    expect(screen.getByLabelText('Scalar')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    rendered.rerender(view(true));
    expect(screen.getByLabelText('Scalar')).toHaveValue('draft');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith('draft'));
  });
  it('re-checks editable, readFailed, and value readiness inside a captured save callback', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    let captured: (() => Promise<unknown>) | undefined;
    const view = (props: { value?: string | undefined; editable: boolean; readFailed?: boolean }) => (
      <SettingsSaveProvider>
        <Scalar {...props} save={save} />
        <CaptureSave onSave={(fn) => { captured = fn; }} />
        <SettingsSaveAction />
      </SettingsSaveProvider>
    );
    const rendered = render(view({ editable: true, value: 'saved' }));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    const staleSave = captured!;

    rendered.rerender(view({ editable: false, value: 'saved' }));
    await staleSave();
    expect(save).not.toHaveBeenCalled();

    rendered.rerender(view({ editable: true, value: 'saved', readFailed: true }));
    await staleSave();
    expect(save).not.toHaveBeenCalled();

    rendered.rerender(view({ editable: true, value: undefined }));
    await staleSave();
    expect(save).not.toHaveBeenCalled();
  });
  it('detects a remote conflict even when the saved value changes to match the draft, and blocks saving until Reset', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const view = (value: string) => <SettingsSaveProvider><Scalar value={value} editable save={save} /><SettingsSaveAction /></SettingsSaveProvider>;
    const rendered = render(view('saved'));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view('draft'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Scalar')).toHaveValue('draft');
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
  });
  it('blocks saving when a background refetch changes the saved value to something else', () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const view = (value: string) => <SettingsSaveProvider><Scalar value={value} editable save={save} /><SettingsSaveAction /></SettingsSaveProvider>;
    const rendered = render(view('saved'));
    fireEvent.change(screen.getByLabelText('Scalar'), { target: { value: 'draft' } });
    rendered.rerender(view('other'));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('Scalar')).toHaveValue('other');
  });
});
