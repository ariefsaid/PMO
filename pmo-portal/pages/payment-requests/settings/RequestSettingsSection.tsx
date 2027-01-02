import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { SettingsChangedMark } from '@/src/components/admin/SettingsChangedMark';
import { useSettingsSaveEntry } from '@/src/components/admin/settingsSaveContext';
import { Button } from '@/src/components/blocks/ActionButton';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { TextField } from '@/src/components/blocks/fields';
import { NumberField } from '@/src/components/blocks/fields/NumberField';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { Switch } from '@/src/components/blocks/Switch';
import { useToast } from '@/src/components/blocks/Toast';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { usePaymentRequestMutations, usePaymentRequestSettings } from '@/src/hooks/useProcurementRecords';
import { formatCurrency } from '@/src/lib/format';
import type { PaymentRequestDocKind, PaymentRequestSettings } from '@/src/lib/paymentRequests/contract';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { parseRefusal, useRefusalText } from '@/src/lib/refusals';
import { RequiredDocumentDialog } from './RequiredDocumentDialog';
import { numberText, settingsOnScreen, WIDTH_RANGE, type SettingsDraft } from './requestSettings';

type DocumentRow = PaymentRequestSettings['required_documents'][number];
const KINDS: readonly PaymentRequestDocKind[] = ['goods', 'service', 'rental'];

/** The switch, the request number and the required documents (`usePaymentRequestSettings`). Host: the payment request group of `pages/admin/panels/AccountingLater.tsx`. Its heading has the id `payment-requests`, which is where the settings catalogue links. */
export const RequestSettingsSection: React.FC = () => {
  const { t } = useTranslation(['paymentRequestsSettings', 'paymentRequests', 'administration']);
  const { toast } = useToast();
  const refusalOf = useRefusalText();
  const mayChange = usePermission()('manage', 'paymentRequest');
  const read = usePaymentRequestSettings();
  const currency = useOrgCurrency();
  const queries = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const { saveSettings, archiveRequiredDocument } = usePaymentRequestMutations();
  const [draft, setDraft] = useState<SettingsDraft>({});
  const [refused, setRefused] = useState<{ code: string | null; text: string } | null>(null);
  const [edited, setEdited] = useState<DocumentRow | 'new' | null>(null);
  const [archived, setArchived] = useState<DocumentRow | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const stored = read.data;
  const shown = stored ? settingsOnScreen(stored, draft) : null;
  const dirty = shown !== null && (Object.keys(shown.changes).length > 0 || shown.problem !== null);
  const change = (next: SettingsDraft) => { setRefused(null); setDraft((d) => ({ ...d, ...next })); };
  useSettingsSaveEntry(mayChange ? {
    dirty, busy: saveSettings.isPending, invalid: shown?.problem != null,
    reset: () => { setDraft({}); setRefused(null); },
    save: async () => {
      if (!shown) return;
      try {
        await saveSettings.mutateAsync(shown.changes);
        // The menu and the purchase page keep their own read of the switch.
        if (shown.changes.enabled !== undefined) void queries.invalidateQueries({ queryKey: orgSwitchKey(orgId, 'paymentRequests') });
        // The card keeps what was typed until the stored values are read again, so no old value shows in between.
        await read.refetch();
        setDraft({});
      } catch (err) {
        const { headline, detail } = refusalOf(err);
        setRefused({ code: parseRefusal(err)?.code ?? null, text: detail || headline });
        throw err;
      }
    },
  } : null);

  const name = t('paymentRequests:setting.name', 'Payment requests');
  const heading = { headingId: 'payment-requests', title: t('administration:adminShell.settingsCard', 'Settings'), name };
  const adminOnly = <AdminOnlyNotice className="text-control text-muted-foreground">{t('administration:orgSwitch.adminOnly', 'Only an Admin can change this.')}</AdminOnlyNotice>;
  if (!stored || !shown) {
    return (
      <SettingsSection {...heading} title={name}>
        {!mayChange && (read.error as { code?: unknown } | null)?.code === '42501' ? <div className="px-4 py-4">{adminOnly}</div>
          : read.isError ? <ListState variant="error" title={t('loadFailed', 'The settings could not be loaded')} sub={t('loadFailedText', 'Your changes are kept.')} onRetry={() => void read.refetch()} /> : <ListState variant="loading" rows={6} />}
      </SettingsSection>
    );
  }

  const erpBlocks = (stored.erp_owned && !stored.erp_ready) || refused?.code === 'PR_ERP_OWNED';
  const used = typeof stored.number_used === 'number' ? stored.number_used : null;
  const numberError = shown.problem === 'used' && used !== null ? t('number.used', 'The first number cannot be below {{lowest}}. Number {{number}} is in use.', { lowest: used + 1, number: numberText(stored.number_prefix, stored.number_width, used) })
    : shown.problem === 'width' ? t('number.widthInvalid', 'Digits is a whole number from {{min}} to {{max}}.', WIDTH_RANGE)
      : shown.problem === 'next' ? t('number.nextInvalid', 'The first number is a whole number from 1.')
        : shown.problem === 'prefix' ? t('number.prefixInvalid', 'The prefix is too long.') : refused?.code === 'PR_NUMBER_USED' ? refused.text : null;
  const disabled = !mayChange || saveSettings.isPending;
  const errorAt = (...problems: (typeof shown.problem)[]) => (problems.includes(shown.problem) || (problems.includes('used') && refused?.code === 'PR_NUMBER_USED') ? numberError : undefined);

  const columns: Column<DocumentRow>[] = [
    { key: 'name', header: t('documents.name', 'Document'), kind: 'primary', cell: (d) => d.name },
    { key: 'note', header: t('documents.note', 'Note for the requester'), cell: (d) => <span className="whitespace-normal text-muted-foreground">{d.note || '—'}</span> },
    { key: 'from', header: t('documents.from', 'Required from'), align: 'num', cell: (d) => (d.min_amount === null ? <span className="text-muted-foreground">{t('documents.everyAmount', 'Every amount')}</span> : formatCurrency(Number(d.min_amount), currency)) },
    { key: 'tax', header: t('paymentRequests:step.tax', 'Tax check'), cell: (d) => (d.tax_document ? <StatusBadge tone="info" icon={<Icon name="check" aria-hidden />}>{t('documents.taxDocument', 'Tax document')}</StatusBadge> : <span className="text-muted-foreground">—</span>) },
  ];
  const rows = KINDS.flatMap((kind) => stored.required_documents.filter((d) => d.kind === kind).sort((a, b) => a.sort - b.sort));
  const kindName = (kind: PaymentRequestDocKind) => ({ goods: t('paymentRequests:docKind.goods', 'Goods'), service: t('paymentRequests:docKind.service', 'Service'), rental: t('paymentRequests:docKind.rental', 'Rental') })[kind];
  const addLabel = t('documents.add', 'Add a required document');

  const archive = async () => {
    if (!archived) return;
    setArchiveError(null);
    try { await archiveRequiredDocument.mutateAsync(archived.id); toast(t('documents.archived', 'Document archived'), archived.name, 'success'); setArchived(null); } catch (err) { const { headline, detail } = refusalOf(err); setArchiveError(detail || headline); }
  };

  return (
    <SettingsSection {...heading} notice={!mayChange && adminOnly}>
      <SettingRow label={name} help={<span id="payment-requests-help">{t('switch.help', 'Members ask for a payment with the required documents. Recording an invoice directly stays possible, as today.')}</span>}>
        <div className="flex min-h-8 items-center gap-2.5">
          <Switch checked={shown.enabled} onChange={(enabled) => change({ enabled })} label={name} describedBy="payment-requests-help" disabled={disabled || (erpBlocks && !shown.enabled)} />
          <span className={disabled || erpBlocks ? 'text-control text-muted-foreground' : 'text-control text-foreground'}>{shown.enabled ? t('switch.on', 'On') : t('switch.off', 'Off')}</span>
          <SettingsChangedMark changed={shown.enabled !== stored.enabled} />
        </div>
        {erpBlocks ? (
          <StatusNotice tone="plain" density="roomy" layout="row" foreground role="note" className="w-full">
            <Icon name="lock" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div><p className="font-medium">{t('switch.erpTitle', 'Not available for your ERP')}</p><p>{t('switch.erpText', 'The supplier invoices of this organisation are made in the ERP. Payment requests wait for proof that your ERP supports them.')}</p></div>
          </StatusNotice>
        ) : refused?.code === 'PR_NOT_READY' ? (
          <StatusNotice tone="error" density="roomy" layout="row" foreground role="alert" className="w-full">
            <Icon name="alert" aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive-text" />
            <div><p className="font-medium">{t('switch.notReadyTitle', 'Cannot be turned on yet')}</p><p>{t('switch.notReadyText', 'The checks and approvals of a request are not available yet. Try again after the next release.')}</p></div>
          </StatusNotice>
        ) : refused && refused.code !== 'PR_NUMBER_USED' && <p role="alert" className="text-control text-destructive-text">{refused.text}</p>}
      </SettingRow>

      <SettingRow label={t('paymentRequests:term.number', 'Request number')} help={t('number.help', 'The number is made when a request is sent for the first time. No gaps.')}>
        <div className="grid w-full grid-cols-[minmax(0,5fr)_minmax(0,5fr)_minmax(0,6fr)] gap-3">
          <TextField code label={t('number.prefix', 'Prefix')} value={shown.prefix} onChange={(prefix) => change({ prefix })} disabled={disabled} aria-invalid={errorAt('prefix') ? true : undefined} aria-describedby="payment-request-number-note" />
          <NumberField label={t('number.width', 'Digits')} value={shown.width} onChange={(width) => change({ width })} disabled={disabled} aria-invalid={errorAt('width') ? true : undefined} aria-describedby="payment-request-number-note" />
          <NumberField label={t('number.first', 'First number')} value={shown.next} onChange={(next) => change({ next })} disabled={disabled} aria-invalid={errorAt('next', 'used') ? true : undefined} aria-describedby="payment-request-number-note" />
        </div>
        {numberError ? <p id="payment-request-number-note" role="alert" className="text-control font-medium text-destructive-text">{numberError}</p> : (
          <p id="payment-request-number-note" className="text-control text-muted-foreground">{t('number.example', 'Example:')} <strong className="font-semibold text-foreground">{shown.example}</strong>. {t('number.exampleNote', 'The first number cannot go down once a number is in use.')}</p>
        )}
      </SettingRow>

      <div className="flex flex-col gap-4 px-4 py-4">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 max-w-prose flex-1 basis-72">
            <h3 className="text-control font-medium text-foreground">{t('documents.title', 'Required documents')}</h3>
            <p className="mt-0.5 text-control text-muted-foreground">{t('documents.help', 'The documents that every request needs, by kind. A request that was sent does not change when this list changes.')}</p>
          </div>
          {mayChange && rows.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() => setEdited('new')}><Icon name="plus" />{addLabel}</Button>}
        </div>
        {rows.length === 0 ? (
          <ListState variant="empty" title={t('documents.empty', 'No required documents yet')} sub={t('documents.emptyText', 'A request can be sent without files. Add what each kind needs.')} action={mayChange ? { label: addLabel, onClick: () => setEdited('new') } : undefined} />
        ) : (
          <>
            <DataTable<DocumentRow> embedded tableId="payment-required-documents" rows={rows} columns={columns} rowKey={(d) => d.id} sortable={false}
              groupBy={(d) => d.kind} groupLabel={(kind) => <>{kindName(kind as PaymentRequestDocKind)}<span className="ml-2 font-normal text-muted-foreground">{t('documents.count', { count: rows.filter((d) => d.kind === kind).length, defaultValue_one: '{{count}} document', defaultValue_other: '{{count}} documents' })}</span></>}
              rowLabel={(d) => d.name}
              rowMenu={mayChange ? (d) => [{ label: t('documents.edit', 'Edit'), onClick: () => setEdited(d) }, { label: t('documents.archive', 'Archive'), onClick: () => { setArchiveError(null); setArchived(d); } }] : undefined} />
            <p className="max-w-prose text-control text-muted-foreground"><strong className="font-semibold text-foreground">{t('documents.taxTitle', 'Tax check.')}</strong> {t('documents.taxHelp', 'Mark the documents that the tax checker reads. When such a file is replaced, the tax check repeats. With no marked document, a new file never repeats the tax check.')}</p>
          </>
        )}
      </div>

      {edited && <RequiredDocumentDialog document={edited === 'new' ? null : edited} nextSort={(kind) => Math.max(0, ...rows.filter((d) => d.kind === kind).map((d) => d.sort)) + 1} currency={currency} onClose={() => setEdited(null)} />}
      <ConfirmDialog open={archived !== null} title={t('documents.archiveTitle', 'Archive {{name}}?', { name: archived?.name })} loading={archiveRequiredDocument.isPending} error={archiveError}
        description={t('documents.archiveText', 'The next requests for {{kind}} no longer need this document. Requests that were sent keep it.', { kind: archived ? kindName(archived.kind) : '' })}
        confirmLabel={t('documents.archive', 'Archive')} onConfirm={() => void archive()} onCancel={() => setArchived(null)} />
    </SettingsSection>
  );
};
