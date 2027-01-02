import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckIcon, PaperclipIcon } from 'lucide-react';
import { Button } from '@/src/components/blocks/ActionButton';
import { Button as LinkButton } from '@/src/components/shadcn/button';
import { cn } from '@/src/components/shadcn/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { FieldError } from '@/src/components/blocks/form/Frame';
import { RecordMenu } from '@/src/components/templates/RecordMenu';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { FILE_INPUT_ACCEPT } from '@/src/lib/fileConstants';
import { MAX_FILE_BYTES } from '@/src/lib/paymentRequests/contract';
import { fileProblem, OTHER_FILES } from './documentFiles';

export interface DocumentRowFile {
  key: string; name: string;
  /** What stands beside the name, such as "version 2". */
  detail?: string;
  /** A newer version that the person attached after the last send, and the version before it. */
  changed?: { earlierKey: string; earlierName: string; label: string };
  state?: 'ready' | 'uploading' | 'failed';
  canView?: boolean;
}
export interface DocumentRow { id: string; name: string; note: string | null; files: DocumentRowFile[] }

export interface DocumentRowsProps {
  rows: readonly DocumentRow[];
  /** Files that serve no required document. A file that the server holds already stays there. */
  others?: readonly (DocumentRowFile & { canRemove?: boolean })[];
  canEdit: boolean;
  busy?: boolean;
  onAdd: (documentId: string, files: File[]) => void;
  onReplace: (documentId: string, fileKey: string, file: File) => void;
  onUseFor: (documentId: string, fileKey: string) => void;
  onRemove: (documentId: string, fileKey: string) => void;
  onRetry?: (fileKey: string) => void;
  onView: (fileKey: string) => void;
  /** The file that the page shows beside the rows. */
  openKey?: string;
}

/** One row for each required document: its name, the note of the Admin until a file is there, its files, and what the person can do with them. */
export const DocumentRows: React.FC<DocumentRowsProps> = ({ rows, others = [], canEdit, busy = false, onAdd, onReplace, onUseFor, onRemove, onRetry, onView, openKey }) => {
  const { t } = useTranslation('paymentRequests');
  const phone = !useIsDesktop(640);
  const pick = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const target = useRef<{ documentId: string; replaces?: string } | null>(null);
  const [problem, setProblem] = useState<{ documentId: string; text: string } | null>(null);

  const choose = (input: HTMLInputElement | null, documentId: string, replaces?: string) => { target.current = { documentId, replaces }; input?.click(); };
  const chosen = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    const at = target.current;
    if (!at || files.length === 0) return;
    const refused = files.map((file) => ({ file, why: fileProblem(file) })).find((f) => f.why);
    if (refused) {
      setProblem({ documentId: at.documentId, text: refused.why === 'size'
        ? t('documents.tooLarge', '{{file}} is larger than {{size}} MB.', { file: refused.file.name, size: MAX_FILE_BYTES / 1024 / 1024 })
        : t('documents.wrongType', '{{file}} has a file type that cannot be attached.', { file: refused.file.name }) });
      return;
    }
    setProblem(null);
    if (at.replaces) onReplace(at.documentId, at.replaces, files[0]);
    else onAdd(at.documentId, files);
  };

  const menu = (documentId: string, file: DocumentRowFile, canRemove = true) => [
    ...(file.canView ? [{ key: 'view', label: t('documents.view', 'View'), onSelect: () => onView(file.key) }] : []),
    ...(canRemove ? [{ key: 'replace', label: t('documents.replace', 'Replace'), onSelect: () => choose(pick.current, documentId, file.key) }] : []),
    ...(documentId === OTHER_FILES ? [] : [{ key: 'add', label: t('documents.add', 'Add a file'), onSelect: () => choose(pick.current, documentId) }]),
    ...(documentId === OTHER_FILES ? [] : rows.filter((other) => other.id !== documentId && !other.files.some((f) => f.key === file.key))
      .map((other) => ({ key: `use-${other.id}`, label: t('documents.useFor', 'Use for {{document}}', { document: other.name }), onSelect: () => onUseFor(other.id, file.key) }))),
    ...(canRemove ? [{ key: 'remove', label: t('documents.remove', 'Remove'), onSelect: () => onRemove(documentId, file.key), danger: true }] : []),
  ].map((item) => ({ ...item, disabled: busy && item.key !== 'view' }));
  const fileMenu = (documentId: string, file: DocumentRowFile, canRemove = true) => (
    <RecordMenu ariaLabel={t('documents.menuFor', 'Actions for {{file}}', { file: file.name })} items={menu(documentId, file, canRemove)} triggerClassName="shrink-0" />
  );
  const viewLink = (file: DocumentRowFile) => (file.key === openKey
    ? <span className="ms-auto shrink-0 text-control text-muted-foreground">{t('documents.open', 'Open now')}</span>
    : <LinkButton type="button" variant="link" size="sm" className="ms-auto shrink-0 px-0 text-primary-text" aria-label={t('documents.viewFile', 'View {{file}}', { file: file.name })} onClick={() => onView(file.key)}>{t('documents.view', 'View')}</LinkButton>
  );
  const attachedMark = <span role="img" aria-label={t('documents.attached', 'Attached')} className="grid size-5 shrink-0 place-items-center rounded-full bg-success text-success-foreground"><CheckIcon aria-hidden className="size-3" strokeWidth={3} /></span>;
  const fileLine = (file: DocumentRowFile) => (
    <span className="min-w-0 [overflow-wrap:anywhere] sm:truncate">{file.detail ? `${file.name} · ${file.detail}` : file.name}{file.state === 'uploading' && <span role="status"> · {t('documents.uploading', 'Uploading')}</span>}</span>
  );
  const problemLine = (documentId: string) => problem?.documentId === documentId && <FieldError>{problem.text}</FieldError>;
  const failedLines = (files: readonly DocumentRowFile[]) => files.filter((file) => file.state === 'failed').map((file) => (
    <div key={file.key} role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-control text-destructive-text">
      <span>{t('documents.uploadFailed', '{{file}} did not upload. The request is saved as a draft.', { file: file.name })}</span>
      {onRetry && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => onRetry(file.key)}><Icon name="refresh" />{t('documents.retry', 'Try again')}</Button>}
    </div>
  ));

  return (
    <>
      {canEdit && <>
        <input ref={pick} type="file" accept={FILE_INPUT_ACCEPT} className="sr-only" tabIndex={-1} aria-label={t('documents.file', 'Document file')} data-testid="request-file-input" onChange={chosen} />
        <input ref={photo} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label={t('documents.photo', 'Document photo')} onChange={chosen} />
      </>}
      <ul className="divide-y divide-border border-t border-border" aria-label={t('documents.title', 'Required documents')}>
        {rows.map((row) => {
          const filled = row.files.length > 0;
          const first = row.files[0];
          if (!canEdit && phone && first) {
            return (
              <li key={row.id} data-testid="request-document-row" className="px-[var(--space-content-inset)] py-1">
                {row.files.map((file, at) => (
                  <button key={file.key} type="button" disabled={!file.canView} aria-label={t('documents.viewFile', 'View {{file}}', { file: file.name })} onClick={() => onView(file.key)} className="flex min-h-11 w-full items-center gap-3 py-2 text-start">
                    {at === 0 ? attachedMark : <span aria-hidden className="size-5 shrink-0" />}
                    <span className="min-w-0 flex-1">{at === 0 && <span className="block text-sm font-medium text-foreground">{row.name}</span>}<span className="flex text-control text-muted-foreground">{fileLine(file)}</span></span>
                    <Icon name="chev" aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  </button>))}
              </li>
            );
          }
          return (
            <li key={row.id} data-testid="request-document-row" className={cn('flex flex-col gap-2 px-[var(--space-content-inset)] py-3', first && first.key === openKey && 'bg-secondary')}>
              <div className="flex items-center gap-3">
                {!canEdit ? <Icon name="file" aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  : filled ? attachedMark
                    : <span role="img" aria-label={t('documents.missing', 'Not attached')} className="size-5 shrink-0 rounded-full border-[1.5px] border-input" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">{row.name}{first?.changed && <StatusBadge tone="info" icon={<></>}>{t('documents.changed', 'Replaced')}</StatusBadge>}</div>
                  {!filled && (row.note || !canEdit) && <div className="text-control text-muted-foreground">{canEdit ? row.note : t('documents.none', 'No file')}</div>}
                  {first && <div className="flex text-control text-muted-foreground">{fileLine(first)}</div>}
                  {first?.changed && (
                    <div className="flex flex-wrap items-center gap-x-1 text-control text-muted-foreground">{first.changed.label}
                      <LinkButton type="button" variant="link" size="sm" className="h-auto min-w-0 whitespace-normal break-all p-0 text-primary-text max-sm:min-h-11" onClick={() => onView(first.changed!.earlierKey)}>{first.changed.earlierName}</LinkButton>
                    </div>
                  )}
                </div>
                {canEdit && first?.changed && !phone && (
                  <Button type="button" variant="outline" className="shrink-0" disabled={busy} aria-label={t('documents.replaceFile', 'Replace {{file}}', { file: first.name })} onClick={() => choose(pick.current, row.id, first.key)}>
                    <PaperclipIcon aria-hidden className="size-4" />{t('documents.replace', 'Replace')}
                  </Button>
                )}
                {canEdit && first && fileMenu(row.id, first)}
                {canEdit && !filled && !phone && (
                  <Button type="button" variant="outline" className="shrink-0" disabled={busy} aria-label={t('documents.attachTo', 'Attach {{document}}', { document: row.name })} onClick={() => choose(pick.current, row.id)}>
                    <PaperclipIcon aria-hidden className="size-4" />{t('documents.attach', 'Attach')}
                  </Button>
                )}
                {!canEdit && first?.canView && viewLink(first)}
              </div>
              {row.files.slice(1).map((file) => (
                <div key={file.key} className="flex items-center gap-3 ps-8 text-control text-muted-foreground">
                  <div className="flex min-w-0 flex-1">{fileLine(file)}</div>
                  {canEdit ? fileMenu(row.id, file) : file.canView && viewLink(file)}
                </div>
              ))}
              {canEdit && !filled && phone && (
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy} aria-label={t('documents.photoOf', 'Take a photo of {{document}}', { document: row.name })} onClick={() => choose(photo.current, row.id)}>{t('documents.takePhoto', 'Photo')}</Button>
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy} aria-label={t('documents.attachTo', 'Attach {{document}}', { document: row.name })} onClick={() => choose(pick.current, row.id)}>{t('documents.choose', 'Choose a file')}</Button>
                </div>
              )}
              {problemLine(row.id)}
              {failedLines(row.files)}
            </li>
          );
        })}
        {others.map((file) => (
          <li key={file.key} data-testid="request-other-file" className="flex flex-col gap-2 px-[var(--space-content-inset)] py-3">
            <div className="flex items-center gap-3">
              <Icon name="file" aria-hidden className={cn('size-4 shrink-0 text-muted-foreground', canEdit && 'mx-0.5')} />
              <div className="flex min-w-0 flex-1 text-sm text-foreground">{fileLine(file)}</div>
              {canEdit && file.canRemove ? fileMenu(OTHER_FILES, file) : file.canView && viewLink(file)}
            </div>
            {failedLines([file])}
          </li>
        ))}
        {canEdit && (
          <li className="px-[calc(var(--space-content-inset)-0.625rem)] py-2">
            <Button type="button" variant="ghost" disabled={busy} className="max-sm:min-h-11" onClick={() => choose(pick.current, OTHER_FILES)}><Icon name="plus" aria-hidden className="size-4" />{t('documents.addOther', 'Add another file')}</Button>
            {problemLine(OTHER_FILES)}
          </li>
        )}
      </ul>
    </>
  );
};
