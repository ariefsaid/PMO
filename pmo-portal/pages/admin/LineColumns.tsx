import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { FormGrid, type SubmitError } from '@/src/components/blocks/form';
import { SelectField, TextArea, TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { Table } from '@/src/components/shadcn/table';
import { useToast } from '@/src/components/blocks/Toast';
import { usePermission } from '@/src/auth/usePermission';
import { useLineColumnMutations, useLineColumns } from '@/src/hooks/useDailySiteReports';
import { LINE_COLUMN_LABEL_MAX, LINE_COLUMN_LIMIT, parseChoices, type LineColumn, type LineColumnKind } from '@/src/lib/repositories/dsrLineColumns';
import { classifyMutationError } from '@/src/lib/classifyMutationError';

/**
 * Administration › Project setup › Site report › Report columns (#3952, REQ-11, migration 3183): the extra columns an organisation
 * keeps on the lines of its daily site reports. An Admin adds a text, number or choice column, renames and reorders it, changes its
 * choices and archives it. The type cannot change after the column is added. Archiving hides a column from new reports; the values
 * old reports hold stay readable. Admin-only via `can('manage', 'lineColumns')` (UX); the Admin-only row rules are the authority.
 */
type Target = { mode: 'create' } | { mode: 'edit'; row: LineColumn };

function ColumnEditor({ target, activeCount, onClose }: { target: Target; activeCount: number; onClose: () => void }) {
  const { t } = useTranslation('administration');
  const { create, update } = useLineColumnMutations();
  const { toast } = useToast();
  const editing = target.mode === 'edit' ? target.row : null;
  const [label, setLabel] = useState(editing?.label ?? '');
  const [kind, setKind] = useState<LineColumnKind>(editing?.kind ?? 'text');
  const [choices, setChoices] = useState((editing?.options ?? []).join('\n'));
  const [order, setOrder] = useState(String(editing?.sort_order ?? activeCount + 1));
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const trimmed = label.trim();
  const options = kind === 'choice' ? parseChoices(choices) : null;
  const sortOrder = /^\d{1,4}$/.test(order.trim()) ? Number(order.trim()) : null;
  const labelError = trimmed.length > LINE_COLUMN_LABEL_MAX ? t('admin.lineColumns.tooLong', 'Use {{max}} characters or fewer.', { max: LINE_COLUMN_LABEL_MAX }) : undefined;
  const choicesError = kind === 'choice' && (options?.length ?? 0) === 0 ? t('admin.lineColumns.needChoices', 'Add at least one choice, one per line.') : undefined;
  const orderError = sortOrder === null ? t('admin.lineColumns.orderNumber', 'Enter a whole number from 0 to 9999.') : undefined;
  const missing = !trimmed || Boolean(choicesError) || sortOrder === null;
  const pending = create.isPending || update.isPending;
  return <EntityFormModal open
    title={editing ? t('admin.lineColumns.editTitle', 'Edit column') : t('admin.lineColumns.addTitle', 'Add a column')}
    submitLabel={editing ? t('admin.lineColumns.save', 'Save') : t('admin.lineColumns.add', 'Add')}
    submitDisabled={missing || Boolean(labelError) || pending} loading={pending} submitError={submitError} dirty onClose={onClose}
    onSubmit={(e) => {
      e.preventDefault();
      if (missing || sortOrder === null) return;
      setSubmitError(null);
      const done = () => { toast(t('admin.lineColumns.saved', 'Column saved'), trimmed, 'success'); onClose(); };
      const run = editing
        ? update.mutateAsync({ id: editing.id, patch: { label: trimmed, options, sortOrder } })
        : create.mutateAsync({ label: trimmed, kind, options, sortOrder });
      run.then(done, (error: unknown) => setSubmitError(classifyMutationError(error, {
        '23505': t('admin.lineColumns.duplicate', 'Another active column already has this name.'),
      })));
    }}>
    <FormGrid>
      <TextField id="line-column-label" label={t('admin.lineColumns.label', 'Name')} value={label} onChange={setLabel} required error={labelError} autoComplete="off" />
      <SelectField id="line-column-kind" label={t('admin.lineColumns.kind', 'Type')} value={kind} onChange={(v) => setKind(v as LineColumnKind)} disabled={Boolean(editing)}
        helper={editing ? t('admin.lineColumns.kindFixed', 'The type cannot change after the column is added.') : undefined}
        options={[
          { value: 'text', label: t('admin.lineColumns.kindText', 'Text') },
          { value: 'number', label: t('admin.lineColumns.kindNumber', 'Number') },
          { value: 'choice', label: t('admin.lineColumns.kindChoice', 'Choice list') },
        ]} />
      <TextField id="line-column-order" label={t('admin.lineColumns.order', 'Order')} value={order} onChange={setOrder} inputMode="numeric" error={orderError} autoComplete="off" />
    </FormGrid>
    {kind === 'choice' && (
      <TextArea id="line-column-choices" label={t('admin.lineColumns.choices', 'Choices, one per line')} value={choices} onChange={setChoices} error={choicesError} rows={4} />
    )}
  </EntityFormModal>;
}

function ColumnList({ canManage }: { canManage: boolean }) {
  const { t } = useTranslation('administration');
  const { toast } = useToast();
  const query = useLineColumns();
  const { setArchived } = useLineColumnMutations();
  const [target, setTarget] = useState<Target | null>(null);
  const rows = query.data ?? [];
  const active = rows.filter((row) => !row.archived_at).length;
  const full = active >= LINE_COLUMN_LIMIT;
  const kindName = (kind: LineColumnKind) => ({ text: t('admin.lineColumns.kindText', 'Text'), number: t('admin.lineColumns.kindNumber', 'Number'), choice: t('admin.lineColumns.kindChoice', 'Choice list') })[kind];
  const change = (row: LineColumn, archived: boolean) => setArchived.mutateAsync({ id: row.id, archived }).catch((error: unknown) => {
    const { headline, detail } = classifyMutationError(error, { '23505': t('admin.lineColumns.nameTaken', 'Another active column already has this name. Rename one of them first.') });
    toast(headline, detail, 'warning');
  });
  return <div className="min-w-0 space-y-3">
    {query.isError && !query.data && <ListState variant="error" title={t('admin.lineColumns.loadError', 'The columns could not be loaded.')} onRetry={() => void query.refetch()} />}
    {!query.data ? (query.isError ? null : <ListState variant="loading" rows={2} />) : (
      <>
        <p className="text-control text-muted-foreground">{t('admin.lineColumns.count', '{{count}} of {{max}} active columns', { count: active, max: LINE_COLUMN_LIMIT })}</p>
        {rows.length === 0 ? <p className="text-control text-muted-foreground">{t('admin.lineColumns.empty', 'No columns yet')}</p> : (
          <Table containerClassName="contents" className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground">
              <th scope="col" className="py-2 pr-4 font-normal">{t('admin.lineColumns.label', 'Name')}</th>
              <th scope="col" className="py-2 pr-4 font-normal">{t('admin.lineColumns.kind', 'Type')}</th>
              {canManage && <th scope="col" className="py-2 font-normal"><span className="sr-only">{t('admin.lineColumns.actions', 'Actions')}</span></th>}
            </tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border" data-testid={`line-column-${row.id}`}>
                  <td className="py-2 pr-4 font-medium">{row.label}{row.archived_at && <span className="block text-control text-muted-foreground">{t('admin.lineColumns.archived', 'Archived')}</span>}</td>
                  <td className="py-2 pr-4">{kindName(row.kind)}{row.options?.length ? <span className="block text-muted-foreground">{row.options.join(', ')}</span> : null}</td>
                  {canManage && <td className="py-2 text-right"><div className="flex justify-end gap-1.5">
                    <Button variant="ghost" size="sm" aria-label={t('admin.lineColumns.editFor', 'Edit {{name}}', { name: row.label })} onClick={() => setTarget({ mode: 'edit', row })}>{t('admin.lineColumns.edit', 'Edit')}</Button>
                    {row.archived_at
                      ? <Button variant="ghost" size="sm" disabled={full || setArchived.isPending} aria-label={t('admin.lineColumns.restoreFor', 'Restore {{name}}', { name: row.label })} onClick={() => void change(row, false)}>{t('admin.lineColumns.restore', 'Restore')}</Button>
                      : <Button variant="ghost" size="sm" disabled={setArchived.isPending} aria-label={t('admin.lineColumns.archiveFor', 'Archive {{name}}', { name: row.label })} onClick={() => void change(row, true)}>{t('admin.lineColumns.archive', 'Archive')}</Button>}
                  </div></td>}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {canManage && <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" disabled={full} onClick={() => setTarget({ mode: 'create' })}>{t('admin.lineColumns.addButton', 'Add column')}</Button>
          {full && <span className="text-control text-muted-foreground">{t('admin.lineColumns.full', 'The limit is reached. Archive a column to add another.')}</span>}
        </div>}
      </>
    )}
    {target && <ColumnEditor target={target} activeCount={active} onClose={() => setTarget(null)} />}
  </div>;
}

export default function LineColumns() {
  const { t } = useTranslation('administration');
  const canManage = usePermission()('manage', 'lineColumns');
  if (!canManage) return null;
  return (
    <section id="line-columns" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="line-columns-heading">
      <div>
        <h2 id="line-columns-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.lineColumns.title', 'Report columns')}</h2>
        <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('admin.lineColumns.helper', 'Extra columns on the progress lines of a site report, such as a weld diameter. Archiving hides a column from new reports; old reports keep its values.')}</p>
      </div>
      <ColumnList canManage={canManage} />
    </section>
  );
}
