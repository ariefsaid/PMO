import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DocumentRows } from './DocumentRows';

it('a file that did not upload is a wrong mark and a red line under the document, with the retry beside it', async () => {
  const onRetry = vi.fn();
  render(<DocumentRows canEdit rows={[{ id: 'd1', name: 'Handover record', note: 'With a stamp', files: [{ key: 'k1', name: 'handover.pdf', state: 'failed' }] }]}
    onAdd={vi.fn()} onReplace={vi.fn()} onUseFor={vi.fn()} onRemove={vi.fn()} onView={vi.fn()} onRetry={onRetry} />);
  const row = within(screen.getByTestId('request-document-row'));
  expect(row.getByRole('img', { name: 'Not uploaded' })).toBeInTheDocument();
  expect(row.queryByRole('img', { name: 'Attached' })).toBeNull();
  expect(row.getByRole('alert')).toHaveTextContent('handover.pdf did not upload. The request is saved as a draft.');
  expect(row.getAllByText(/handover\.pdf/)).toHaveLength(1);
  await userEvent.click(row.getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalledWith('k1');
});
