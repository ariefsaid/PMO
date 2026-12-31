import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaperFormLink, SiteReportPaperForm } from './SiteReportPaperForm';
import type { DsrReport } from '@/src/lib/db/dailySiteReports';

const upload = vi.fn();
vi.mock('@/src/hooks/useDailySiteReports', () => ({ useDailySiteReportMutations: () => ({ uploadPhoto: { mutateAsync: upload, isPending: false } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { dailySiteReport: { photoUrl: vi.fn().mockResolvedValue('https://example.test/p.jpg') } } }));

const report = { id: 'r1', status: 'draft' } as unknown as DsrReport;

afterEach(() => { cleanup(); upload.mockReset(); });

describe('the empty paper form action opens the camera picker', () => {
  it('on a phone the button opens the picker of the camera and the chosen photo is sent as the paper form', async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<PaperFormLink photos={[]} reportId="r1" report={report} />);
    const input = screen.getByTestId('dsr-paper-form-input') as HTMLInputElement;
    expect(input.getAttribute('capture')).toBe('environment');
    const click = vi.spyOn(input, 'click');
    await user.click(screen.getByRole('button', { name: 'Add a photo of the paper form' }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(scroll).not.toHaveBeenCalled();
    const file = new File(['x'], 'form.jpg', { type: 'image/jpeg' });
    await user.upload(input, file);
    await waitFor(() => expect(upload).toHaveBeenCalledWith({ report, file, kind: 'paper_form' }));
  });

  it('on the desktop panel the same button opens the picker', async () => {
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient()}><SiteReportPaperForm photos={[]} reportId="r1" report={report} /></QueryClientProvider>);
    const click = vi.spyOn(screen.getByTestId('dsr-paper-form-input') as HTMLInputElement, 'click');
    await user.click(screen.getByRole('button', { name: 'Add a photo of the paper form' }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('a failed upload says so and offers a retry of the same photo', async () => {
    const user = userEvent.setup();
    upload.mockRejectedValue(new Error('network'));
    render(<PaperFormLink photos={[]} reportId="r1" report={report} />);
    await user.upload(screen.getByTestId('dsr-paper-form-input'), new File(['x'], 'form.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    upload.mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(upload.mock.calls[1][0].file).toBe(upload.mock.calls[0][0].file);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('with a photo on file the phone shows View paper form and no picker', () => {
    render(<PaperFormLink photos={[{ id: 'p', report_id: 'r1', kind: 'paper_form', file_path: 'o/r1/form.jpg', created_at: '2026-03-10T08:00:00Z', uploaded_by_id: null } as never]} reportId="r1" report={report} />);
    expect(screen.getByRole('button', { name: 'View paper form' })).toBeInTheDocument();
    expect(screen.queryByTestId('dsr-paper-form-input')).toBeNull();
  });
});
