import { AdministrationActions, AdministrationTitleAddon } from '@/src/components/admin/AdministrationActions';
import React, { useState } from 'react';
import { UNSAFE_LocationContext, UNSAFE_NavigationContext } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { type SubmitError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ListPage } from '@/src/components/templates/ListPage';
import { usePermission } from '@/src/auth/usePermission';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useFxRates, useFxRateMutations } from '@/src/hooks/useFxRates';
import { FX_RATE_PAGE_SIZE } from '@/src/lib/db/fxRates';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { useProfileNamesByIds } from '@/src/hooks/useProfileNames';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatDay, formatNumberExact } from '@/src/lib/format';
import { missingFxRateDates } from '@/src/lib/import/fxRatePreview';
import { repositories } from '@/src/lib/repositories';
import type { FxCommitCounts, FxRateInput, FxRateRow } from '@/src/lib/repositories/types';
import FxRateForm from '@/src/components/fx/FxRateForm';
import FxRateUpload from '@/src/components/fx/FxRateUpload';

import { DataTable, type Column } from '@/src/components/templates/table';
import { WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { usePageSize } from '@/src/hooks/usePageSize';
interface FormTarget {
  row?: FxRateRow;
  draft?: FxRateInput;
}

const AdministrationExchangeRates: React.FC = () => {
  const { t } = useTranslation();
  const may = usePermission();
  const { realRole, effectiveRole } = useEffectiveRole();
  const viewOnly = realRole !== effectiveRole;
  const orgDay = useFxOrgDay(true);
  const { toast } = useToast();
  const mutations = useFxRateMutations();
  const location = React.useContext(UNSAFE_LocationContext)?.location;
  const navigator = React.useContext(UNSAFE_NavigationContext)?.navigator;
  const [localCursors, setLocalCursors] = useState<string[]>([]);
  const cursorStack = location ? new URLSearchParams(location.search).getAll('fxCursor') : localCursors;
  const setCursorStack = (update: React.SetStateAction<string[]>) => {
    if (!location || !navigator) { setLocalCursors(update); return; }
    const params = new URLSearchParams(location.search);
    const current = params.getAll('fxCursor');
    const next = typeof update === 'function' ? update(current) : update;
    params.delete('fxCursor');
    next.forEach((value) => params.append('fxCursor', value));
    if (next.length) params.set('page', String(next.length + 1)); else params.delete('page');
    navigator.push({ pathname: location.pathname, search: params.toString() ? `?${params}` : '', hash: location.hash }, location.state);
  };
  const [pageSize, setPageSize] = usePageSize(FX_RATE_PAGE_SIZE, { pageKey: ['fxCursor', 'page'] });
  const cursor = cursorStack.at(-1);
  const rates = useFxRates(cursor, ...(pageSize === FX_RATE_PAGE_SIZE ? [] : [pageSize] as const));
  // C13 (#1012, migration 0291): the rate trigger stamps `created_by` / `updated_by` / `updated_at`
  // on every row and the screen never rendered them, so "who set this rate" had no answer here.
  // The names are a SECOND, independent read, only for the people on this page: if it fails the rates
  // stay readable and the person is named as unknown (with the error card and its own Retry under the
  // table), never left blank.
  const users = useProfileNamesByIds(
    (rates.data?.rows ?? []).flatMap((row) => { const id = row.updated_by ?? row.created_by; return id ? [id] : []; }),
  );
  const [formTarget, setFormTarget] = useState<FormTarget | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [manualError, setManualError] = useState<SubmitError | null>(null);
  const [manualChecking, setManualChecking] = useState(false);
  const [pendingManual, setPendingManual] = useState<FxRateInput | null>(null);
  const [pendingManualRow, setPendingManualRow] = useState<FxRateRow | null>(null);
  const [overwriteRate, setOverwriteRate] = useState<number | null>(null);
  const canUpload = may('upload', 'fxRate', { record: { viewOnly } });
  const canCreate = may('create', 'fxRate', { record: { viewOnly } });
  const canEdit = may('edit', 'fxRate', { record: { viewOnly } });
  const busy = orgDay.isPending || orgDay.isError || !orgDay.day;
  // S-38 (RF-054): an empty reference-rate history must offer its setup path where the user
  // is looking. When the list is empty the Upload action moves into the empty state (one
  // primary action), so the header stands down instead of duplicating it.
  const listEmpty = rates.isSuccess && (rates.data?.rows.length ?? 0) === 0;

  const openUpload = () => {
    if (!may('upload', 'fxRate', { record: { viewOnly } }) || busy) return;
    setFormTarget(null);
    setUploadOpen(true);
  };

  const announceSaved = (counts: FxCommitCounts) => {
    toast(
      t(
        'fx.saved',
        'Rates saved: {{new}} new, {{changed}} changed, {{unchanged}} unchanged.',
        counts,
      ),
      '',
      'success',
    );
    setCursorStack([]);
    setFormTarget(null);
    setUploadOpen(false);
    setManualError(null);
    setPendingManual(null);
    setPendingManualRow(null);
    setOverwriteRate(null);
  };

  const commitManual = async (input: FxRateInput, target: FormTarget) => {
    const permitted = target.row ? canEdit : canCreate;
    if (!permitted) return;
    setManualError(null);
    try {
      const counts = await mutations.upsert.mutateAsync([input]);
      announceSaved(counts);
    } catch (error) {
      const classified = classifyMutationError(error);
      setManualError({ headline: classified.headline, detail: classified.detail });
      setFormTarget({ ...target, draft: input });
      setPendingManual(null);
      setPendingManualRow(null);
      setOverwriteRate(null);
    }
  };

  const submitManual = async (input: FxRateInput) => {
    const target = formTarget ?? {};
    if (target.row ? !canEdit : !canCreate) return;
    setManualChecking(true);
    setManualError(null);
    try {
      const existing = await repositories.fxRates.existing([input.rate_date]);
      const current = existing.find((rate) => rate.rate_date === input.rate_date);
      if (current && current.rate !== input.rate) {
        setPendingManual(input);
        setPendingManualRow(target.row ?? null);
        setOverwriteRate(current.rate);
        setFormTarget(null);
      } else {
        await commitManual(input, target);
      }
    } catch (error) {
      const classified = classifyMutationError(error);
      setManualError({ headline: classified.headline, detail: classified.detail });
      setFormTarget({ ...target, draft: input });
    } finally {
      setManualChecking(false);
    }
  };

  const cancelOverwrite = () => {
    if (!pendingManual) return;
    setFormTarget({ ...(pendingManualRow ? { row: pendingManualRow } : {}), draft: pendingManual });
    setPendingManual(null);
    setPendingManualRow(null);
    setOverwriteRate(null);
  };

  const confirmOverwrite = () => {
    if (!pendingManual || mutations.upsert.isPending) return;
    const target: FormTarget = pendingManualRow ? { row: pendingManualRow } : {};
    if (target.row ? !canEdit : !canCreate) {
      setPendingManual(null);
      setPendingManualRow(null);
      setOverwriteRate(null);
      return;
    }
    void commitManual(pendingManual, target);
  };

  // Who last wrote this rate, in words: the directory name when it is known, and an actor the
  // directory cannot resolve is said as unknown rather than left blank (C5/C13) — never a raw id.
  const changedBy = (row: FxRateRow): string => {
    const actorId = row.updated_by ?? row.created_by;
    if (!actorId) return t('fx.actorNotRecorded', 'Not recorded');
    const person = users.data?.find((user) => user.id === actorId)?.full_name?.trim();
    if (person) return person;
    return users.isPending
      ? t('fx.actorResolving', 'Loading the name…')
      : t('history.unknownUser', 'Unknown user');
  };

  const columns: Column<FxRateRow>[] = [
    {
      key: 'rate_date',
      header: t('fx.date', 'Publication date'),
      cell: (row) => formatDay(row.rate_date),
      exportValue: (row) => row.rate_date,
    },
    {
      key: 'rate',
      header: t('fx.rate', 'IDR per USD'),
      align: 'num',
      cell: (row) => <span className="tabular-nums">{formatNumberExact(row.rate)}</span>,
      exportValue: (row) => row.rate,
    },
    {
      key: 'source',
      header: t('fx.source', 'Source'),
      cell: (row) => row.source,
      exportValue: (row) => row.source,
    },
    {
      key: 'changed_by',
      header: t('fx.setBy', 'Set by'),
      cell: (row) => changedBy(row),
      exportValue: (row) => changedBy(row),
    },
    {
      key: 'changed_at',
      header: t('fx.lastChange', 'Last change'),
      // The table's own date scale (formatDay), so the audit column reads like the column beside it.
      cell: (row) => <span className="tabular-nums">{formatDay(row.updated_at)}</span>,
      exportValue: (row) => row.updated_at,
    },
  ];

  return (
    <section aria-labelledby="fx-rates-heading" className="min-w-0">
      <h2 id="fx-rates-heading" className="sr-only">{t('admin.nav.exchangeRates', 'Exchange rates')}</h2>
      <AdministrationActions><div className="flex flex-wrap items-center justify-end gap-2">
        {canUpload && !listEmpty && (
          <Button disabled={busy} aria-describedby={busy ? 'fx-actions-unavailable' : undefined} onClick={openUpload}>
            <Icon name="upload" />{t('fx.upload', 'Upload file')}
          </Button>
        )}
        {canCreate && (
          <Button
            variant="outline"
            disabled={busy}
            aria-describedby={busy ? 'fx-actions-unavailable' : undefined}
            onClick={() => {
              if (!may('create', 'fxRate', { record: { viewOnly } })) return;
              setManualError(null);
              setFormTarget({});
            }}
          >
            <Icon name="plus" />{t('fx.newRate', 'Add one rate')}
          </Button>
        )}
      </div></AdministrationActions>
      {busy && <p id="fx-actions-unavailable" role="status" className="mb-3 text-control text-muted-foreground">
        {orgDay.isError
          ? t('fx.actionsUnavailableError', 'Actions are unavailable because organization currency could not be read.')
          : t('fx.actionsUnavailableLoading', 'Wait for the organization currency to load before using these actions.')}
      </p>}

      {rates.data && !rates.isError && <AdministrationTitleAddon><span data-testid="list-page-count">{rates.data.total !== null
        ? t('administration:fxListCountLine', { count: rates.data.total, defaultValue: '{{count}} exchange rates' })
        : rates.data.nextCursor ? t('administration:fxListLoadedCount', { count: rates.data.rows.length, defaultValue: '{{count}} exchange rates loaded, more available' })
          : t('administration:fxListCountLine', { count: cursorStack.length * pageSize + rates.data.rows.length, defaultValue: '{{count}} exchange rates' })}</span></AdministrationTitleAddon>}
      <ListPage title={t('admin.nav.exchangeRates', 'Exchange rates')} headingLevel={2} hideHeader>
        {orgDay.isPending ? (
          <ListState variant="loading" rows={1} testId="fx-org-day-loading" />
        ) : orgDay.isError || !orgDay.day ? (
          <ListState
            variant="error"
            title={t('fx.orgCurrencyError', 'Could not resolve the organization currency.')}
            sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
            retryLabel={t('fx.retry', 'Retry')}
            onRetry={orgDay.retry}
          />
        ) : rates.isPending ? (
          <ListState variant="loading" rows={5} testId="fx-rates-loading" />
        ) : rates.isError ? (
          <ListState
            variant="error"
            title={t('fx.loadError', 'Exchange rates could not be loaded.')}
            sub={t('admin.loadErrorSub', 'The request failed. Check your connection and try again.')}
            retryLabel={t('fx.retry', 'Retry')}
            onRetry={() => void rates.refetch()}
          />
        ) : !rates.data?.rows.length ? (
          <ListState
            variant="empty"
            className="p-6"
            icon="upload"
            title={t('fx.empty', 'No JISDOR rates yet')}
            sub={
              canUpload
                ? `${t('fx.emptyBody', 'Upload JISDOR history to show rupiah equivalents.')} ${t(
                    'uxs38.emptyScope',
                    'Accounting records never change.',
                  )}`
                : `${t('fx.emptyBody', 'Upload JISDOR history to show rupiah equivalents.')} ${t(
                    'uxs38.emptyScope',
                    'Accounting records never change.',
                  )} ${t(
                    'uxs38.emptyNeedRole',
                    viewOnly
                      ? 'Stop viewing as another role to upload rates.'
                      : 'Admin or Finance can upload them.',
                  )}`
            }
            stateId="fx-rates-empty"
            role={realRole ?? undefined}
            module="administration"
            action={
              canUpload
                ? { label: t('fx.upload', 'Upload file'), onClick: openUpload }
                : undefined
            }
          />
        ) : (
          <>
            {(rates.data.nextCursor || cursorStack.length > 0) &&
              missingFxRateDates(rates.data.rows.map((row) => row.rate_date)).length > 0 && (
                <ListState
                  variant="partial"
                  className="mb-2"
                  title={t('exchangeRates.pageGapsPartial', { ns: 'administration', defaultValue: 'These gaps cover this page only; use the page controls to review other dates.' })}
                />
              )}
            <p data-testid="fx-page-summary" className="mx-3 my-2 text-sm text-muted-foreground">
              {t('uxs38.pageSummary', 'Dates from {{first}} to {{last}}: {{count}} with rates', {
                first: formatDay(rates.data.rows[rates.data.rows.length - 1].rate_date),
                last: formatDay(rates.data.rows[0].rate_date),
                count: new Set(rates.data.rows.map((row) => row.rate_date)).size,
              })}
              {(() => {
                const gaps = missingFxRateDates(rates.data.rows.map((row) => row.rate_date));
                return gaps.length > 0 ? (
                  <> · {t('uxs38.pageGaps', 'No rate for {{dates}}', { dates: gaps.map((d) => formatDay(d)).join(', ') })}</>
                ) : null;
              })()}
              {rates.data.nextCursor && (
                <>
                  {' · '}
                  {t('uxs38.moreEarlier', 'earlier rates on the next pages')}
                </>
              )}
              {/* T1: the page states what these rates are FOR wherever the history is loaded — they
                  feed display equivalents and never write an accounting record. (The empty state
                  said it; a loaded page did not.) */}
              {' · '}
              {t('administration:exchangeRates.displayOnly', 'Display equivalents only')}
            </p>
            <DataTable<FxRateRow>
              rows={rates.data.rows}
              columns={columns}
              rowKey={(row) => row.id}
              rowMenu={
                canEdit
                  ? (row) => [
                      {
                        label: t('fx.editRate', 'Edit rate'),
                        onClick: () => {
                          if (!may('edit', 'fxRate', { record: { viewOnly } })) return;
                          setManualError(null);
                          setFormTarget({ row });
                        },
                      },
                    ]
                  : undefined
              }
              tableId="administrationexchangerates-table"
              cardBelow={810}
              accessibleName={t('admin.nav.exchangeRates', 'Exchange rates')} />
            {users.isError && (
              <div className="mx-3 mt-2">
                <ListState
                  variant="error"
                  title={t('fx.actorDirectoryError', "Couldn't read the people who changed these rates")}
                  sub={t('fx.actorDirectoryErrorSub', 'Each rate still shows the day it changed; the person is not named until this read succeeds.')}
                  retryLabel={t('fx.retry', 'Retry')}
                  onRetry={() => void users.refetch()}
                />
              </div>
            )}
            <WindowPaginationFooter page={cursorStack.length + 1} pageSize={pageSize} onPageSizeChange={(size) => { setLocalCursors([]); setPageSize(size); }} shown={rates.data.rows.length}
              total={rates.data.total ?? undefined} hasMore={Boolean(rates.data.nextCursor)} sequential statusTestId="fx-rates-range"
              onPageChange={(next) => {
                if (next <= cursorStack.length + 1) setCursorStack((stack) => stack.slice(0, next - 1));
                else if (rates.data?.nextCursor) setCursorStack((stack) => [...stack, rates.data!.nextCursor!]);
              }} />
          </>
        )}
      </ListPage>

      {uploadOpen && orgDay.day && (
        <FxRateUpload
          today={orgDay.day}
          canUpload={canUpload}
          onClose={() => setUploadOpen(false)}
          onCommitted={announceSaved}
        />
      )}
      {formTarget && orgDay.day && (
        <FxRateForm
          key={`${formTarget.row?.id ?? 'new'}:${formTarget.draft?.rate_date ?? ''}:${formTarget.draft?.rate ?? ''}`}
          row={formTarget.row}
          draft={formTarget.draft}
          today={orgDay.day}
          loading={manualChecking || mutations.upsert.isPending}
          submitError={manualError}
          onClose={() => setFormTarget(null)}
          onSubmit={(input) => void submitManual(input)}
        />
      )}
      <ConfirmDialog
        open={pendingManual !== null}
        title={t('fx.overwrite', 'Replace the rate for {{date}}?', {
          date: pendingManual ? formatDay(pendingManual.rate_date) : '',
        })}
        description={
          <div className="space-y-1">
            <p>{pendingManual ? formatDay(pendingManual.rate_date) : ''}</p>
            <p>
              {t('fx.overwriteValues', '{{old}} → {{new}} IDR per USD', {
                old: formatNumberExact(overwriteRate ?? 0),
                new: formatNumberExact(pendingManual?.rate ?? 0),
              })}
            </p>
          </div>
        }
        confirmLabel={t('fx.saveRates', 'Save rates')}
        cancelLabel={t('entityForm.cancel', 'Cancel')}
        loading={mutations.upsert.isPending}
        onConfirm={confirmOverwrite}
        onCancel={cancelOverwrite}
      />
    </section>
  );
};

export default AdministrationExchangeRates;
