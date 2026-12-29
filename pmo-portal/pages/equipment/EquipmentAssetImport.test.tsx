import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ list: vi.fn(), descriptor: vi.fn((vendors: unknown) => ({ vendors })) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { company: { list: h.list } } }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/components/import/ImportWizard', () => ({
  ImportWizard: ({ descriptor, onClose }: { descriptor: { vendors: { name: string }[] }; onClose: (didImport: boolean) => void }) => (
    <div role="dialog">{descriptor.vendors.map((v) => v.name).join()}<button onClick={() => onClose(true)}>Done</button></div>
  ),
}));
vi.mock('@/src/lib/import', () => ({ makeEquipmentImportDescriptor: h.descriptor }));
import { EquipmentAssetImport } from './EquipmentAssetImport';

beforeEach(() => { h.list.mockReset(); });

it('#3733 offers Import at once and reads the suppliers only when it is pressed', async () => {
  h.list.mockResolvedValue([{ id: 'v1', name: 'Crane hire' }]);
  const onImported = vi.fn();
  render(<EquipmentAssetImport onImported={onImported} />);
  const button = screen.getByRole('button', { name: 'Import' });
  expect(h.list).not.toHaveBeenCalled();
  await userEvent.click(button);
  expect(await screen.findByRole('dialog')).toHaveTextContent('Crane hire');
  expect(h.list).toHaveBeenCalledTimes(1);
  expect(h.list).toHaveBeenCalledWith({ type: 'Vendor' });
  await userEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(onImported).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('shows that it is working while the suppliers load, and a second press reads nothing more', async () => {
  let answer: (rows: unknown[]) => void = () => {};
  h.list.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  render(<EquipmentAssetImport onImported={() => {}} />);
  const button = screen.getByRole('button', { name: 'Import' });
  await userEvent.click(button);
  await userEvent.click(button);
  expect(button).toHaveAttribute('aria-busy', 'true');
  expect(h.list).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  answer([]);
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'));
});

it('blocks import after a vendor read failure and allows a successful retry', async () => {
  h.list.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
  render(<EquipmentAssetImport onImported={() => {}} />);
  await userEvent.click(screen.getByRole('button', { name: 'Import' }));
  await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});
