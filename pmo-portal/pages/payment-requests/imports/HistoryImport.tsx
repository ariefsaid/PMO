import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldRow, FieldRowActions } from '@/src/components/blocks/fields/FieldRow';
import { TextField } from '@/src/components/blocks/fields/TextField';
import { StatTiles } from '@/src/components/blocks/figures/StatTiles';
import { Icon } from '@/src/components/blocks/Icon';
import { SettingRow } from '@/src/components/blocks/SettingRow';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';
import { ImportWizard } from '@/src/components/import';
import { Badge } from '@/src/components/shadcn/badge';
import { Button as LinkButton } from '@/src/components/shadcn/button';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { usePaymentRequestImportResult, usePaymentRequestMutations, usePaymentRequestSettings } from '@/src/hooks/useProcurementRecords';
import { formatDay, formatNumberWhole } from '@/src/lib/format';
import { makePaymentHistoryImportDescriptor, newHistoryImportSession, type HistoryImportSession } from '@/src/lib/import/paymentHistoryDescriptor';
import type { PaymentHistoryImportResult, PaymentRequestSettings } from '@/src/lib/paymentRequests/contract';
import { HistoryResult, historyCounts, isNotLoaded, useDownloadNotLoaded, useLinkCheck } from './HistoryResult';
import { FormDialog } from '@/src/components/blocks/dialogs/FormDialog';

/** The database takes a name such as files.example.com, and at most 50 of them. */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const MAX_HOSTS = 50;
const partsOf = (text: string) => text.toLowerCase().split(/[\s,;]+/).filter(Boolean);

/** The hosts whose document links may be checked. They are fixed before the file, because the first saved rows store them with the import. */
function HostsDialog({ onNext, onClose }: { onNext: (hosts: string[]) => void; onClose: () => void }) {
  const { t } = useTranslation('paymentRequestsImport');
  const [hosts, setHosts] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  const typed = partsOf(text);
  const all = [...new Set([...hosts, ...typed])];
  const typedOk = typed.every((host) => host.length <= 253 && HOST.test(host)) && all.length <= MAX_HOSTS;
  const take = () => {
    setWrong(!typedOk);
    if (!typedOk) return null;
    setHosts(all);
    setText('');
    return all;
  };
  const label = t('paymentRequestsImport:hosts.label', 'Allowed document hosts');
  return (
    <FormDialog frame="ruled"
      title={t('paymentRequestsImport:hosts.title', 'Import request history')} onClose={onClose}
      description={t('paymentRequestsImport:hosts.step', 'First choose the hosts of the document links. Then choose the file.')}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('paymentRequestsImport:field.cancel', 'Cancel')}</Button>
        <Button variant="primary" disabled={all.length === 0} onClick={() => { const chosen = take(); if (chosen) onNext(chosen); }}>{t('paymentRequestsImport:hosts.next', 'Next')}</Button>
      </>}
    >
      {hosts.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-2">
          {hosts.map((host) => (
            <li key={host}>
              <Badge variant="secondary" className="h-auto max-w-full gap-1 py-1 text-control">
                <span className="break-all whitespace-normal">{host}</span>
                <button type="button" className="touch-target grid size-5 shrink-0 place-items-center rounded-full hover:bg-accent" aria-label={t('paymentRequestsImport:hosts.remove', 'Remove {{host}}', { host })} onClick={() => setHosts(hosts.filter((other) => other !== host))}>
                  <Icon name="x" className="size-3.5" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <FieldRow onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement && (event.key === 'Enter' || event.key === ',') && text.trim()) { event.preventDefault(); take(); }
      }}>
        <TextField
          label={label} required code value={text} onChange={(next) => { setText(next); setWrong(false); }} placeholder="files.example.com" wrapperClassName="min-w-0 flex-1 basis-60"
          error={wrong ? t('paymentRequestsImport:hosts.invalid', 'Enter a host name such as files.example.com, without https:// and without a path. Up to {{max}} hosts.', { max: MAX_HOSTS }) : undefined}
          helper={t('paymentRequestsImport:hosts.help', 'PMO checks the document links after the data is saved, only on these hosts and only with https. It never opens private network addresses.')}
        />
        <FieldRowActions><Button variant="outline" className="touch-target" disabled={typed.length === 0} onClick={take}>{t('paymentRequestsImport:hosts.add', 'Add host')}</Button></FieldRowActions>
      </FieldRow>
    </FormDialog>
  );
}

const nextNumberOf = (settings: PaymentRequestSettings | undefined) => (settings ? `${settings.number_prefix}${String(settings.next_number).padStart(settings.number_width, '0')}` : undefined);

function HistoryWizard({ session, onClose }: { session: HistoryImportSession; onClose: (saved: boolean) => void }) {
  const { t } = useTranslation('paymentRequestsImport');
  const { importPreview: { mutateAsync: importPreview }, importSave: { mutateAsync: importSave } } = usePaymentRequestMutations();
  const nextNumber = nextNumberOf(usePaymentRequestSettings().data);
  const descriptor = useMemo(() => makePaymentHistoryImportDescriptor(session, { importPreview, importSave }, t, nextNumber), [session, importPreview, importSave, t, nextNumber]);
  return <ImportWizard descriptor={descriptor} onClose={onClose} />;
}

/** The last import: when, by whom, and how many rows it loaded and refused. */
function LastImportRow({ result, children }: { result: PaymentHistoryImportResult | undefined; children?: React.ReactNode }) {
  const { t } = useTranslation('paymentRequestsImport');
  const counts = result && historyCounts(result);
  const day = result?.created_at ? formatDay(result.created_at) : undefined;
  return (
    <SettingRow label={t('paymentRequestsImport:history.last', 'Last import')}
      help={day && result?.created_by_name ? t('paymentRequestsImport:history.lastBy', '{{date}}, by {{name}}', { date: day, name: result.created_by_name }) : day}>
      {counts && (
        <StatTiles columns={4} frameClassName="w-full" tiles={[
          { label: t('paymentRequestsImport:history.count.all', 'Rows in the file'), value: formatNumberWhole(counts.all) },
          { label: t('paymentRequestsImport:history.result.loaded', 'Loaded'), value: formatNumberWhole(counts.loaded) },
          { label: t('paymentRequestsImport:refused', 'Refused'), value: formatNumberWhole(counts.refused), tone: counts.refused > 0 ? 'neg' : undefined },
          { label: t('paymentRequestsImport:history.badge.leftOut', 'Left out'), value: formatNumberWhole(counts.leftOut) },
        ]} />
      )}
      {children}
    </SettingRow>
  );
}

/** The last import that the database holds. Nothing before the first one. */
function StoredImport() {
  const { data: result } = usePaymentRequestImportResult(null);
  return result?.batch_id ? <LastImportRow result={result} /> : null;
}

/** The import that this page finished: its counts, the whole result and the rows to correct. It starts the link check, which goes on when the result is closed. */
function FinishedImport({ session }: { session: HistoryImportSession }) {
  const { t } = useTranslation('paymentRequestsImport');
  const links = useLinkCheck(session.batchId);
  const [open, setOpen] = useState(true);
  const { data: result } = usePaymentRequestImportResult(session.batchId, links.status !== 'checking');
  const download = useDownloadNotLoaded(session);
  return (
    <LastImportRow result={result}>
      <div className="flex flex-wrap gap-4">
        <LinkButton variant="link" className="h-auto p-0 text-primary-text max-sm:min-h-11" onClick={() => setOpen(true)}>{t('paymentRequestsImport:history.see', 'See the result and the total per project')}</LinkButton>
        {result && result.rows.some(isNotLoaded) && <LinkButton variant="link" className="h-auto p-0 text-primary-text max-sm:min-h-11" onClick={() => void download(result)}>{t('paymentRequestsImport:history.downloadShort', 'Download the refused rows')}</LinkButton>}
      </div>
      {open && <HistoryResult session={session} links={links} onClose={() => setOpen(false)} />}
    </LastImportRow>
  );
}

/** The import of earlier requests. Host: `pages/admin/panels/AccountingLater.tsx`. */
export const HistoryImport: React.FC = () => {
  const { t } = useTranslation('paymentRequestsImport');
  const may = usePermission();
  const [step, setStep] = useState<'hosts' | HistoryImportSession | null>(null);
  const [finished, setFinished] = useState<HistoryImportSession | null>(null);
  const on = useOrgSwitch('paymentRequests').data === true;
  // An Admin imports the history. The database functions refuse everyone else.
  if (!on || !may('manage', 'paymentRequest')) return null;
  return (
    <SettingsSection
      id="payment-history" headingId="payment-history" title={t('paymentRequestsImport:history.card', 'History from the old system')}
      description={t('paymentRequestsImport:history.cardSub', 'Load earlier requests into PMO as records, so the old system can be closed. Only an Admin.')}
    >
      <SettingRow
        label={t('paymentRequestsImport:history.button', 'Import history')}
        help={t('paymentRequestsImport:history.buttonHelp', 'A finished request becomes a read-only record with no cost, invoice or payment. An open request becomes a draft. The next automatic number does not change.')}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" className="touch-target" onClick={() => setStep('hosts')}><Icon name="upload" />{t('paymentRequestsImport:history.button', 'Import history')}</Button>
          <span className="text-control text-muted-foreground">{t('paymentRequestsImport:history.fileKind', '.xlsx or .csv file with a header row')}</span>
        </div>
      </SettingRow>
      {finished ? <FinishedImport key={finished.batchId} session={finished} /> : <StoredImport />}
      {step === 'hosts' && <HostsDialog onClose={() => setStep(null)} onNext={(hosts) => setStep(newHistoryImportSession(hosts))} />}
      {step !== null && step !== 'hosts' && (
        <HistoryWizard session={step} onClose={(saved) => {
          if (saved) setFinished(step);
          setStep(null);
        }} />
      )}
    </SettingsSection>
  );
};
