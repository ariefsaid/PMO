/**
 * #1505 P8 (FR-OPP-093): the bill's taxes and the payment's journal, chosen from PMO's mirror of Odoo's directories. Disabled with
 * a plain reason when the directory is empty or was last read more than a day ago, so a pick is never made from nothing or from a
 * list nobody has refreshed. Ceiling: one page of 100 taxes (a company has far fewer purchase taxes); search arrives if that bites.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { useAuth } from '@/src/auth/useAuth';
import { useMasterRecords, useMasterSummary } from '@/src/hooks/useOdoo';
import { usePagedPickerSearch } from '@/src/hooks/usePagedPickerSearch';
import { repositories } from '@/src/lib/repositories';
import { formatRelativeTime } from '@/src/lib/relativeTime';
import type { ListMasterInput, MirrorKind, MasterRecord } from '@/src/lib/repositories/types';

const STALE_AFTER_MS = 24 * 3_600_000;
const PAGE = 25;
const NO_FILTER = {};
/** Only a bank or cash journal can pay a bill; the database re-checks (set_odoo_payment_journal_default / the payment body). */
const PAYABLE_JOURNALS = ['bank', 'cash'];

/**
 * What the directory holds right now. `error` is a failed read (of the list or of its age): it is told apart from `empty`, because
 * "nothing read yet" would be false. A directory last read over a day ago is `stale` and nothing in it can be newly chosen.
 */
function useDirectory(kind: MirrorKind, filter: Partial<ListMasterInput> = {}, pageSize = 100) {
  const records = useMasterRecords({ kind, ...filter, page: 1, pageSize });
  const summary = useMasterSummary(kind);
  const rows: MasterRecord[] = (records.data?.rows ?? []) as MasterRecord[];
  const total = records.data?.total ?? rows.length;
  const asOf = summary.data?.asOf ?? null;
  const age = asOf === null ? Number.NaN : Date.parse(asOf);
  const stale = !Number.isFinite(age) || Date.now() - age > STALE_AFTER_MS;
  const failed = (records.isError && records.data === undefined) || (summary.isError && summary.data === undefined);
  const state: 'loading' | 'error' | 'empty' | 'stale' | 'ready' = failed ? 'error'
    : records.data === undefined || summary.data === undefined ? 'loading' : total === 0 ? 'empty' : stale ? 'stale' : 'ready';
  const retry = () => { if (records.isError) void records.refetch(); if (summary.isError) void summary.refetch(); };
  return { rows, asOf, state, retry };
}

/** The reason an unavailable directory gives, with Try again for a failed read. Outside any disabled group so the button works. */
function useReason(state: ReturnType<typeof useDirectory>['state'], asOf: string | null, retry: () => void, words: { empty: string; stale: (age: string) => string }) {
  const { t } = useTranslation('procurement');
  if (state === 'error') {
    return (
      <>
        {t('odoo.directory.errorReason', 'The list could not be read. Try again.')}{' '}
        <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={retry}>{t('odoo.directory.retry', 'Try again')}</button>
      </>
    );
  }
  if (state === 'empty') return words.empty;
  if (state === 'stale') return words.stale(formatRelativeTime(asOf));
  return null;
}

/** One searched, paged read of a directory kind: the server filters (search, journal type) before it pages, so no choice hides past page one. */
function useChoiceSearch(kind: MirrorKind, enabled: boolean, filter: Partial<ListMasterInput>, toOption: (r: MasterRecord) => ComboboxOption | null) {
  const orgId = useAuth().currentUser?.org_id;
  const search = usePagedPickerSearch(['odoo', 'choice-search', orgId, kind, filter], Boolean(orgId) && enabled, async (term, offset) => {
    const out = await repositories.odoo.listMasterRecords({ kind, ...filter, search: term || undefined, page: offset / PAGE + 1, pageSize: PAGE });
    return { rows: out.rows.map((r) => ({ id: r.external_id, row: r })), hasMore: offset + out.rows.length < out.total };
  });
  const { rows, ...rest } = search;
  const options = useMemo(() => (enabled ? rows.flatMap(({ row }) => { const o = toOption(row); return o ? [o] : []; }) : []), [rows, enabled]); // eslint-disable-line react-hooks/exhaustive-deps -- toOption is an inline pure function at every caller, so only the rows decide the result
  return { ...rest, options };
}

/** A picker over a directory kind with search, paging, an off-page saved label and the stale / empty / failed states. */
function DirectoryCombobox({ kind, filter, toOption, value, onChange, onClear, id, label, hideLabel, noun, placeholder, savedLabel, words, clearable }: {
  kind: MirrorKind; filter: Partial<ListMasterInput>; toOption: (r: MasterRecord) => ComboboxOption | null; value: string;
  onChange: (id: string) => void; onClear?: () => void; id: string; label: string; hideLabel?: boolean; noun: string; placeholder: string;
  savedLabel: string; words: { empty: string; stale: (age: string) => string }; clearable?: boolean;
}) {
  const { t } = useTranslation('procurement');
  const dir = useDirectory(kind, filter, 1);
  const [picked, setPicked] = useState<ComboboxOption | null>(null);
  // A saved choice outside the page (or no longer active) is read by id for its name only; it is never offered as a new choice.
  const named = useMasterRecords({ kind, externalIds: [value], includeInactive: true, page: 1, pageSize: 1 }, Boolean(value));
  const search = useChoiceSearch(kind, dir.state === 'ready', filter, toOption);
  const reason = useReason(dir.state, dir.asOf, dir.retry, words);
  const savedRow = (named.data?.rows ?? []).find((r) => r.external_id === value);
  const selected: ComboboxOption | null = !value ? null
    : picked?.value === value ? picked
    : { value, label: savedRow?.name ? (toOption(savedRow as MasterRecord)?.label ?? savedRow.name) : savedLabel };
  const { options, ...paging } = search;
  return (
    <Combobox
      id={id}
      label={label}
      hideLabel={hideLabel}
      noun={noun}
      value={value || null}
      selectedOption={selected}
      onChange={(next, option) => { setPicked(option); onChange(next); }}
      clearable={clearable}
      onClear={() => { setPicked(null); onClear?.(); }}
      placeholder={placeholder}
      disabled={dir.state !== 'ready'}
      helper={reason ?? undefined}
      serverSearch={{ ...paging, options, moreLabel: t('odoo.directory.more', 'Show more') }}
    />
  );
}

export const OdooTaxPicker: React.FC<{ value: string[]; onChange: (ids: string[]) => void }> = ({ value, onChange }) => {
  const { t } = useTranslation('procurement');
  const { rows, asOf, state, retry } = useDirectory('tax', { purpose: 'purchase' });
  const disabled = state !== 'ready';
  const reason = useReason(state, asOf, retry, { empty: t('odoo.taxes.emptyReason', 'No taxes have been read from Odoo yet.'), stale: (age) => t('odoo.taxes.staleReason', 'The tax list was last read {{age}}; refresh the Odoo connection first.', { age }) });
  return (
    <div className="min-w-0">
    <fieldset disabled={disabled} className="min-w-0 border-0 p-0" aria-describedby={reason ? 'odoo-tax-reason' : undefined}>
      <legend className="mb-1 text-sm font-semibold text-muted-foreground">{t('odoo.taxes.label', 'Taxes')}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {rows.map((r) => (
          <Checkbox
            key={r.external_id}
            checked={value.includes(r.external_id)}
            onChange={(checked) => onChange(checked ? [...value, r.external_id] : value.filter((v) => v !== r.external_id))}
            label={r.name}
          >
            {r.name}
          </Checkbox>
        ))}
      </div>
    </fieldset>
    {/* Outside the fieldset: a disabled group would also disable the Try again button of a failed read. */}
    <p id={reason ? 'odoo-tax-reason' : undefined} className="mt-1 text-sm text-muted-foreground">
      {reason ?? t('odoo.taxes.defaultHint', "Leave all unticked to use your organisation's default taxes.")}
    </p>
    </div>
  );
};

export const OdooJournalSelect: React.FC<{ value: string; onChange: (id: string) => void; id?: string; label?: string }> = ({ value, onChange, id = 'odoo-payment-journal', label }) => {
  const { t } = useTranslation('procurement');
  const filter = useMemo(() => ({ journalTypes: PAYABLE_JOURNALS }), []);
  return (
    <DirectoryCombobox
      kind="journal"
      filter={filter}
      toOption={(r) => (PAYABLE_JOURNALS.includes(String((r.attrs as { type?: unknown }).type)) ? { value: r.external_id, label: r.name, sub: r.code ?? undefined } : null)}
      id={id}
      label={label ?? t('odoo.journal.label', 'Pay from')}
      noun="journal"
      value={value}
      onChange={onChange}
      onClear={() => onChange('')}
      clearable
      placeholder={t('odoo.journal.default', 'Default journal')}
      savedLabel={t('odoo.journal.saved', 'Saved journal {{id}}', { id: value })}
      words={{
        empty: t('odoo.journal.emptyReason', 'No payment journals have been read from Odoo yet.'),
        stale: (age) => t('odoo.journal.staleReason', 'The journal list was last read {{age}}; refresh the Odoo connection first.', { age }),
      }}
    />
  );
};

/** Selects an Odoo account from the mirrored directory, searched by name or code; unavailable or old data cannot be chosen. */
export const OdooAccountSelect: React.FC<{ value: string; onChange: (id: string) => void; id: string; label: string; hideLabel?: boolean }> = ({ value, onChange, id, label, hideLabel }) => {
  const { t } = useTranslation('procurement');
  return (
    <DirectoryCombobox
      kind="account"
      filter={NO_FILTER}
      toOption={(r) => ({ value: r.external_id, label: [r.code, r.name].filter(Boolean).join(' · ') })}
      id={id}
      label={label}
      hideLabel={hideLabel}
      noun="account"
      value={value}
      onChange={onChange}
      placeholder={t('odoo.accounts.choose', 'Choose an account')}
      // A saved account the list does not hold (old or empty list) must not read as "not set".
      savedLabel={t('odoo.accounts.saved', 'Saved account {{id}}', { id: value })}
      words={{
        empty: t('odoo.accounts.emptyReason', 'No accounts have been read from Odoo yet.'),
        stale: (age) => t('odoo.accounts.staleReason', 'The account list was last read {{age}}; refresh the Odoo connection first.', { age }),
      }}
    />
  );
};
