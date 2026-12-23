import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * #2706 — the Admin's attendance target (AC-ATR-009). Off is a real choice and the default; only an Admin sees the
 * control (the database enforces it — organizations' Admin-only update policy plus 1436's column grant).
 */
const h = vi.hoisted(() => ({
  canManage: true,
  loaded: true,
  failed: false,
  target: 75 as number | null,
  mutateAsync: vi.fn(),
}));

vi.mock('@/src/hooks/useAttendanceRate', () => ({
  useAttendanceTarget: () => ({ data: h.failed ? undefined : h.target, isSuccess: h.loaded && !h.failed, isError: h.failed, refetch: vi.fn() }),
  useSetAttendanceTarget: () => ({ mutateAsync: h.mutateAsync, isPending: false }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));

import OrgAttendanceTarget from './OrgAttendanceTarget';

const renderPanel = () => render(<ToastProvider><OrgAttendanceTarget /></ToastProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  h.failed = false;
  h.canManage = true;
  h.loaded = true;
  h.target = 75;
  h.mutateAsync.mockResolvedValue(undefined);
});

describe('attendance target setting (#2706)', () => {
  it('follows a server change while untouched and clears the draft only after saving', async () => {
    const panel = renderPanel();
    h.target = 85;
    panel.rerender(<ToastProvider><OrgAttendanceTarget /></ToastProvider>);
    const field = screen.getByLabelText('Target rate (%)');
    expect(field).toHaveValue('85');
    const user = userEvent.setup();
    await user.clear(field);
    await user.type(field, '90');
    h.mutateAsync.mockImplementation(async () => { h.target = 90; });
    await user.click(screen.getByRole('button', { name: 'Save target' }));
    h.target = 95;
    panel.rerender(<ToastProvider><OrgAttendanceTarget /></ToastProvider>);
    expect(field).toHaveValue('95');
  });
  it('AC-ATR-011 keeps a draft typed before the target read resolves', async () => {
    h.loaded = false;
    h.target = null;
    const panel = renderPanel();
    await userEvent.setup().type(screen.getByLabelText('Target rate (%)'), '80.1');
    h.loaded = true;
    h.target = 75;
    panel.rerender(<ToastProvider><OrgAttendanceTarget /></ToastProvider>);
    expect(screen.getByLabelText('Target rate (%)')).toHaveValue('80.1');
    expect(screen.getByRole('button', { name: 'Save target' })).toBeEnabled();
  });
  it.each(['80.1', '0.29', '92.25'])('saves the valid target %s from the form', async (value) => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Target rate (%)');
    await user.clear(field);
    await user.type(field, value);
    await user.click(screen.getByRole('button', { name: 'Save target' }));
    expect(h.mutateAsync).toHaveBeenCalledWith(Number(value));
    expect(screen.queryByText('Give the target at most two decimals.')).toBeNull();
  });

  it.each([
    ['92.255', 'Give the target at most two decimals.'],
    ['100.01', 'The target runs from 0 to 100.'],
  ])('refuses the invalid target %s without writing', async (value, message) => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Target rate (%)');
    await user.clear(field);
    await user.type(field, value);
    await user.click(screen.getByRole('button', { name: 'Save target' }));
    expect(h.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  describe('in the viewer number convention', () => {
    afterEach(() => resetActiveLocale());
    it.each([['id-ID', '92,25', 92.25], ['en-US', '92.25', 92.25]])('%s: the target typed "%s" is saved as %s', async (numberLocale, typed, saved) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      const user = userEvent.setup();
      renderPanel();
      const field = screen.getByLabelText('Target rate (%)');
      await user.clear(field);
      await user.type(field, typed);
      await user.click(screen.getByRole('button', { name: 'Save target' }));
      expect(h.mutateAsync).toHaveBeenCalledWith(saved);
    });
    it.each([['id-ID', '92.25'], ['en-US', '92,25']])('%s: the target typed in the other convention ("%s") is refused without writing', async (numberLocale, typed) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      const user = userEvent.setup();
      renderPanel();
      const field = screen.getByLabelText('Target rate (%)');
      await user.clear(field);
      await user.type(field, typed);
      await user.click(screen.getByRole('button', { name: 'Save target' }));
      expect(h.mutateAsync).not.toHaveBeenCalled();
      expect(screen.getByText('The target runs from 0 to 100.')).toBeInTheDocument();
    });
    it.each([['id-ID', '92,5'], ['en-US', '92.5']])('%s: a stored target of 92.5 is shown as "%s", a figure the field reads back as 92.5', async (numberLocale, shown) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      h.target = 92.5;
      renderPanel();
      expect(screen.getByLabelText('Target rate (%)')).toHaveValue(shown);
      expect(screen.queryByText('The target runs from 0 to 100.')).toBeNull();
    });
  });

  it('AC-ATR-009 an Admin sees the saved target and saves a new one', async () => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Target rate (%)');
    expect(field).toHaveValue('75');
    await user.clear(field);
    await user.type(field, '90');
    await user.click(screen.getByRole('button', { name: 'Save target' }));
    expect(h.mutateAsync).toHaveBeenCalledWith(90);
  });

  it('AC-ATR-009 with no target it says the view is off, and there is nothing to turn off', () => {
    h.target = null;
    renderPanel();
    expect(screen.getByLabelText('Target rate (%)')).toHaveValue('');
    expect(screen.getByText('Off: the attendance-rate view is not offered.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull();
  });

  it('AC-ATR-009 an Admin turns the target off', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(h.mutateAsync).toHaveBeenCalledWith(null);
  });

  it('refuses a percentage outside 0–100 without writing it', async () => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Target rate (%)');
    await user.clear(field);
    await user.type(field, '101');
    await user.click(screen.getByRole('button', { name: 'Save target' }));
    expect(h.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('The target runs from 0 to 100.')).toBeInTheDocument();
  });

  it('shows nothing to anyone who may not change the target', () => {
    h.canManage = false;
    renderPanel();
    expect(screen.queryByText('Attendance target')).toBeNull();
  });
});

describe('shared attendance target drafts', () => {
  const panel = () => <ToastProvider><SettingsSaveProvider><OrgAttendanceTarget /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>;

  it('stages turning off, resets, and keeps the draft until a successful retry', async () => {
    const user = userEvent.setup();
    render(panel());
    const field = screen.getByLabelText('Target rate (%)');
    expect(screen.queryByRole('button', { name: 'Save target' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(field).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(field).toHaveValue('75');
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    await user.type(field, '{Enter}');
    expect(h.mutateAsync).not.toHaveBeenCalled();
    h.mutateAsync.mockRejectedValueOnce(new Error('Target write failed'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Target write failed')).toBeInTheDocument();
    expect(field).toHaveValue('');
    h.mutateAsync.mockImplementationOnce(async () => { h.target = null; });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutateAsync).toHaveBeenCalledTimes(2);
    expect(h.mutateAsync).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('keeps Turn off registered for reset during a failed refresh', async () => {
    const user = userEvent.setup();
    const view = render(panel());
    await user.click(screen.getByRole('button', { name: 'Turn off' }));
    h.failed = true;
    view.rerender(panel());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    h.failed = false;
    view.rerender(panel());
    expect(screen.getByLabelText('Target rate (%)')).toHaveValue('75');
    expect(h.mutateAsync).not.toHaveBeenCalled();
  });

  it('blocks invalid drafts and waits for the loaded target before saving', async () => {
    const user = userEvent.setup();
    h.loaded = false;
    const view = render(panel());
    const field = screen.getByLabelText('Target rate (%)');
    await user.clear(field);
    await user.type(field, '92.255');
    expect(screen.getByText('Give the target at most two decimals.')).toBeVisible();
    await user.keyboard('{Backspace}');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    h.loaded = true;
    view.rerender(panel());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutateAsync).toHaveBeenCalledWith(92.25);
  });

  it('marks a staged attendance target and clears the mark on Reset without writing', async () => {
    h.canManage = true; h.target = 75; h.mutateAsync.mockReset();
    render(<ToastProvider><SettingsSaveProvider><OrgAttendanceTarget /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>);
    const field = screen.getByLabelText('Target rate (%)');
    await userEvent.clear(field);
    await userEvent.type(field, '90');
    expect(screen.getByText('Changed')).toBeVisible();
    expect(h.mutateAsync).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(field).toHaveValue('75');
    expect(h.mutateAsync).not.toHaveBeenCalled();
  });
});
