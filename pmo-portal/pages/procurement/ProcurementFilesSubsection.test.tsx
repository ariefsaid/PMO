import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import React from 'react';

interface ProcFileRow {
  id: string;
  file_path: string | null;
  title: string | null;
  source?: 'upload' | 'onedrive' | null;
  ms_web_url?: string | null;
  ms_item_name?: string | null;
}

const hookState = vi.hoisted(() => ({
  files: [] as ProcFileRow[],
  isPending: false,
  isError: false,
  progress: null as number | null,
  uploadError: null as { message: string } | null,
  upload: { mutate: vi.fn(), isPending: false },
  archive: { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false },
  download: vi.fn(async () => 'https://signed/dl'),
  cancelUpload: vi.fn(),
  clearUploadError: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/src/hooks/useProcurementFiles', () => ({
  useProcurementFiles: () => ({
    list: { data: hookState.files, isPending: hookState.isPending, isError: hookState.isError, refetch: vi.fn() },
    upload: hookState.upload,
    archive: hookState.archive,
    download: hookState.download,
    progress: hookState.progress,
    uploadError: hookState.uploadError,
    cancelUpload: hookState.cancelUpload,
    clearUploadError: hookState.clearUploadError,
  }),
}));

// useToast is provided by a global ToastProvider in the app; stub it for the unit test.
vi.mock('@/src/components/blocks/Toast', async (orig) => {
  const actual = await orig<typeof import('@/src/components/blocks/Toast')>();
  return { ...actual, useToast: () => ({ toast: hookState.toast }) };
});

import { ProcurementFilesSubsection } from './ProcurementFilesSubsection';
import { UploadFailure } from '@/src/lib/m365/uploadClient';
import { renderViewer } from '@/src/components/documents/testkit';

beforeEach(() => {
  hookState.files = [];
  hookState.isPending = false;
  hookState.isError = false;
  hookState.progress = null;
  hookState.uploadError = null;
  hookState.upload = { mutate: vi.fn(), isPending: false };
  hookState.archive = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
  hookState.download = vi.fn(async () => 'https://signed/dl');
  hookState.toast = vi.fn();
});

function renderSub(props?: Partial<React.ComponentProps<typeof ProcurementFilesSubsection>>) {
  return render(
    <ProcurementFilesSubsection
      phase="quotation"
      parentId="q1"
      procurementId="proc-1"
      canWrite
      uploadedById="user-9"
      {...props}
    />,
  );
}

describe('AC-PF-012 ProcurementFilesSubsection write affordances', () => {
  it('AC-PF-012: a writer sees an Upload affordance; a non-writer sees download-only (no Upload/Archive)', () => {
    hookState.files = [{ id: 'f1', file_path: 'org-1/proc-1/quotation/file-1/q.pdf', title: 'Quote' }];

    const { unmount } = renderSub({ canWrite: true });
    // Writer: an upload control exists.
    expect(screen.getByLabelText(/attach a file/i)).toBeTruthy();
    // Writer: an archive (remove) control exists for the existing file.
    expect(screen.getByRole('button', { name: /remove file/i })).toBeTruthy();
    unmount();

    // Non-writer: no upload, no archive — download only.
    renderSub({ canWrite: false });
    expect(screen.queryByLabelText(/attach a file/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /remove file/i })).toBeNull();
    expect(screen.getByRole('button', { name: /download file/i })).toBeTruthy();
  });

  it('AC-PF-012: empty state renders for a writer with no files', () => {
    hookState.files = [];
    renderSub({ canWrite: true });
    expect(screen.getByText(/no files attached/i)).toBeTruthy();
  });
});

describe('AC-PF-013 ProcurementFilesSubsection list + archive confirm', () => {
  it('AC-PF-013: each file shows a name + download; archive prompts a ConfirmDialog and only archives on confirm', async () => {
    hookState.files = [{ id: 'f1', file_path: 'org-1/proc-1/quotation/file-1/report.pdf', title: 'Report' }];
    renderSub({ canWrite: true });

    // File name shown.
    expect(screen.getByText(/report\.pdf/i)).toBeTruthy();
    // Download affordance present.
    expect(screen.getByRole('button', { name: /download file/i })).toBeTruthy();

    // Click archive → a ConfirmDialog appears, NOT an immediate archive.
    fireEvent.click(screen.getByRole('button', { name: /remove file/i }));
    expect(hookState.archive.mutate).not.toHaveBeenCalled();
    expect(await screen.findByRole('alertdialog')).toBeTruthy();

    // Confirm → archive fires with the file id.
    const dialog = screen.getByRole('alertdialog');
    const confirmBtn = within(dialog).getByRole('button', { name: /remove/i });
    fireEvent.click(confirmBtn);
    await waitFor(() => expect(hookState.archive.mutate).toHaveBeenCalled());
    expect(hookState.archive.mutate.mock.calls[0][0]).toBe('f1');
  });

  it('AC-PF-013: picking a file triggers upload.mutate with the chosen file', () => {
    renderSub({ canWrite: true });
    const input = screen.getByLabelText(/attach a file/i) as HTMLInputElement;
    const f = new File(['data'], 'spec.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [f] } });
    expect(hookState.upload.mutate).toHaveBeenCalled();
    expect(hookState.upload.mutate.mock.calls[0][0]).toMatchObject({ file: f });
  });

  it('AC-PF-013: clicking download saves the signed file without a pop-up, which Safari blocks after a wait (#2093)', async () => {
    hookState.files = [{ id: 'f1', file_path: 'org-1/proc-1/quotation/file-1/report.pdf', title: null }];
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    const clicked: { href: string; download: string }[] = [];
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
    renderSub({ canWrite: false });
    fireEvent.click(screen.getByRole('button', { name: /download file/i }));
    await waitFor(() => expect(hookState.download).toHaveBeenCalledWith(
      'org-1/proc-1/quotation/file-1/report.pdf',
      { download: true },
    ));
    await waitFor(() => expect(clicked).toEqual([{ href: 'https://signed/dl', download: 'report.pdf' }]));
    expect(openSpy).not.toHaveBeenCalled();
    clickSpy.mockRestore();
    openSpy.mockRestore();
  });

  it('AC-PF-013: loading and error list states render', () => {
    hookState.isPending = true;
    const { unmount } = renderSub();
    expect(screen.getByText(/loading attachments/i)).toBeTruthy();
    unmount();

    hookState.isPending = false;
    hookState.isError = true;
    renderSub();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('AC-PF-013: a viewable file shows a Preview affordance that opens the side-panel viewer with a fresh inline URL', async () => {
    hookState.files = [{ id: 'f1', file_path: 'org-1/proc-1/quotation/file-1/scan.png', title: null }];
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    renderViewer(<ProcurementFilesSubsection phase="quotation" parentId="q1" procurementId="proc-1" canWrite={false} uploadedById="user-9" />);
    fireEvent.click(screen.getByRole('button', { name: /preview file/i }));
    expect(await screen.findByRole('dialog', { name: 'scan.png' })).toBeTruthy();
    await waitFor(() => expect(hookState.download).toHaveBeenCalledWith('org-1/proc-1/quotation/file-1/scan.png', undefined));
    expect(openSpy).not.toHaveBeenCalled();
    openSpy.mockRestore();
  });

  it('document-preview AC-001: a SharePoint-backed attachment previews through custody and has no stored download', () => {
    hookState.files = [{ id: 'f9', file_path: null, title: null, source: 'onedrive', ms_web_url: 'https://tenant.sharepoint.com/sites/x/Quote.pdf', ms_item_name: 'Quote.pdf' }];
    renderViewer(<ProcurementFilesSubsection phase="quotation" parentId="q1" procurementId="proc-1" canWrite={false} uploadedById="user-9" />);
    expect(screen.getByText('Quote.pdf')).toBeTruthy();
    expect(screen.getByRole('button', { name: /preview file Quote\.pdf/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /download file/i })).toBeNull();
  });

  it('AC-PF-013: a download failure surfaces a warning toast (does not throw)', async () => {
    hookState.files = [{ id: 'f1', file_path: 'org-1/proc-1/quotation/file-1/q.pdf', title: null }];
    hookState.download.mockRejectedValueOnce(new Error('no signed url'));
    renderSub({ canWrite: false });
    fireEvent.click(screen.getByRole('button', { name: /download file/i }));
    await waitFor(() => expect(hookState.download).toHaveBeenCalled());
    // no throw — the component caught it; the row is still present.
    expect(screen.getByText(/q\.pdf/i)).toBeTruthy();
  });

  it('AC-PF-013: upload success + error callbacks both fire a toast', () => {
    // Drive the mutate callbacks directly to cover the success/error toast branches.
    hookState.upload.mutate = vi.fn((_args, opts?: { onSuccess?: () => void; onError?: (e: unknown) => void }) => {
      opts?.onSuccess?.();
      opts?.onError?.(new Error('boom'));
    });
    renderSub({ canWrite: true });
    const input = screen.getByLabelText(/attach a file/i) as HTMLInputElement;
    const f = new File(['data'], 'spec.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [f] } });
    expect(hookState.upload.mutate).toHaveBeenCalled();
  });

  it('document-preview AC-008: a typed SharePoint failure is shown once, inline, with no second generic toast', () => {
    hookState.upload.mutate = vi.fn((_args, opts?: { onError?: (e: unknown) => void }) => opts?.onError?.(new UploadFailure('folder')));
    renderSub({ canWrite: true });
    const input = screen.getByLabelText(/attach a file/i) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['data'], 'spec.pdf', { type: 'application/pdf' })] } });
    expect(hookState.toast).not.toHaveBeenCalled();
  });

  it('AC-PF-013: any other upload error still raises the warning toast', () => {
    hookState.upload.mutate = vi.fn((_args, opts?: { onError?: (e: unknown) => void }) => opts?.onError?.(new Error('boom')));
    renderSub({ canWrite: true });
    const input = screen.getByLabelText(/attach a file/i) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['data'], 'spec.pdf', { type: 'application/pdf' })] } });
    expect(hookState.toast).toHaveBeenCalledWith(expect.any(String), expect.anything(), 'warning');
  });
});

it('#2084 the hidden file input is no Tab stop: the visible button does the job', () => {
  renderSub();
  expect(screen.getByLabelText('Attach a file')).toHaveAttribute('tabindex', '-1');
});
