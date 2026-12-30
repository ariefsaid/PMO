import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { FramedListItem } from '@/src/components/blocks/FramedList';
import React, { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { rowActionName } from '@/src/lib/ui/rowActionName';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card, CardHead, CardPad } from '@/src/components/blocks/Card';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { usePermission } from '@/src/auth/usePermission';
import { WithheldPrice } from '@/src/components/blocks/figures';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { formatCurrency, formatDay, formatNumberExact } from '@/src/lib/format';
import {
  usePoDraftLines, usePoPosition, useSubcontractAcceptances, useSubcontractCapExceptions, useSubcontractMutations,
} from '@/src/hooks/useSubcontract';
import { useUsers } from '@/src/hooks/useUsers';
import { useDocuments } from '@/src/hooks/useDocuments';
import type { SubcontractAcceptanceWithLines, SubcontractCapExceptionRow, SubcontractPoPositionRow } from '@/src/lib/db/subcontracts';
import SubcontractAcceptanceModal from './SubcontractAcceptanceModal';
import { SubcontractLinesEditor, SubcontractAttributeModal } from './SubcontractLinesEditor';
import { ProjectDocumentLink } from '@/src/components/documents/targets/ProjectDocumentLink';
import PoVariationModal from './PoVariationModal';
import { PoVariationsList } from './PoVariationsList';

/**
 * A subcontract purchase's BoQ lines against the work verified and billed (#1513 S7.2): PO qty, verified,
 * billed, payable and verified-not-on-PO per line, the acceptances that produced them, and the bills the cap
 * could not attribute. Figures come straight from the server position; a failed read shows the error and NO
 * figures, and a `null` billed/payable (a role that may not read invoices) is a dash, never 0.
 */
export interface SubcontractLinesSectionProps {
  readOnly?: boolean;
  poId: string;
  procurementId: string;
  projectId: string;
  currency: string;
  currentUserId?: string;
  projectManagerId?: string | null;
}

const DAY_MS = 86_400_000;
const value = (qty: number, rate: number) => Math.round(qty * rate * 100) / 100;

export const SubcontractLinesSection: React.FC<SubcontractLinesSectionProps> = ({
  readOnly = false, poId, procurementId, projectId, currency, currentUserId, projectManagerId = null,
}) => {
  const { t } = useTranslation('procurement');
  const permission = usePermission();
  const may: typeof permission = (...args) => !readOnly && permission(...args);
  const { toast } = useToast();
  const maySeePrices = useMaySeePrices();
  const position = usePoPosition(poId);
  const issued = (position.data ?? []).length > 0;
  const draft = usePoDraftLines(poId, !position.isPending && !position.isError && !issued);
  const acceptances = useSubcontractAcceptances(poId);
  const exceptions = useSubcontractCapExceptions(procurementId);
  const mutations = useSubcontractMutations(poId, procurementId);

  const [confirmIssue, setConfirmIssue] = useState(false);
  const [editing, setEditing] = useState(false);
  const [acceptance, setAcceptance] = useState<{ draft: SubcontractAcceptanceWithLines | null } | null>(null);
  // The register names a signed document: read it when an acceptance names one or the dialog opens.
  const documents = useDocuments(projectId, acceptance !== null || (acceptances.data ?? []).some((a) => a.document_id));
  // The member list decides only whether a person who prepared a draft may confirm it themselves: read it for that dialog.
  const needsMembers = acceptance !== null && Boolean(currentUserId) && acceptance.draft?.prepared_by === currentUserId;
  const users = useUsers({ enabled: needsMembers });
  const [attribute, setAttribute] = useState<SubcontractCapExceptionRow | null>(null);
  const [variation, setVariation] = useState<{ row: SubcontractPoPositionRow; origin: 'pre_work' | 'post_work' } | null>(null);
  // #2088: the acceptance's default date is the organization's business day, never the UTC day.
  const orgToday = useOrgToday();

  const canEditLines = may('edit', 'subcontractLines');
  const canPrepare = may('prepare', 'subcontractAcceptance', { currentUserId, record: { project_manager_id: projectManagerId } });
  const canRequestVariation = may('request', 'poVariation', { currentUserId, record: { requested_by_id: currentUserId } });
  const soleOperator = (users.data ?? []).filter((u) => u.status === 'active').length === 1;

  const fail = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  if (position.isPending) return <Card><CardHead>{t('subcontract.lines.title', 'Subcontract BoQ lines')}</CardHead><CardPad><ListState variant="loading" shape="table" rows={3} /></CardPad></Card>;
  if (position.isError) {
    return (
      <Card>
        <CardHead>{t('subcontract.lines.title', 'Subcontract BoQ lines')}</CardHead>
        <CardPad>
          <ListState variant="error" title={t('subcontract.lines.loadError', 'The subcontract position could not be loaded.')}
            onRetry={() => void position.refetch()} retryLabel={t('subcontract.lines.retry', 'Retry')} />
        </CardPad>
      </Card>
    );
  }

  const rows: SubcontractPoPositionRow[] = position.data ?? [];
  const billedKnown = rows.every((r) => r.billed !== null);
  const billedTotal = rows.reduce((sum, r) => sum + value(r.billed ?? 0, r.rate), 0);
  const now = Date.now();
  const draftLines = draft.data ?? [];
  const exceptionRows = exceptions.data ?? [];
  const dash = '—';
  const num = (n: number | null) => (n === null ? dash : formatNumberExact(n));

  const reasonLabel = (reason: string) => reason === 'no_lines'
    ? t('subcontract.exceptions.reason.no_lines', 'billed without line quantities')
    : t('subcontract.exceptions.reason.other', 'could not be checked against the cap ({{reason}})', { reason });

  return (
    <Card data-testid="subcontract-lines">
      <CardHead
        actions={
          <div className="flex gap-2">
            {issued && (
              <Link to="/subcontract-certificates" className={buttonClasses('outline', 'sm')}>
                {t('subcontract.certificates.link', 'Progress certificates')}
              </Link>
            )}
            {issued && canPrepare && (
              <Button variant="primary" size="sm" onClick={() => setAcceptance({ draft: null })}>
                {t('subcontract.acceptance.record', 'Record acceptance')}
              </Button>
            )}
            {!issued && canEditLines && (
              <Button variant="outline" size="sm" disabled={draft.isPending || draft.isError} onClick={() => setEditing(true)}>
                {t('subcontract.lines.setLines', 'Set BoQ lines')}
              </Button>
            )}
          </div>
        }
      >
        {t('subcontract.lines.title', 'Subcontract BoQ lines')}
      </CardHead>
      <CardPad className="flex flex-col gap-3">
        {/* The database returns no priced line to this person, so an empty position does not mean that nothing is issued. */}
        {!issued && !maySeePrices ? <WithheldPrice /> : !issued && draft.isError ? (
          <ListState variant="error" quiet title={t('subcontract.lines.draftLoadError', 'Draft BoQ lines could not be loaded.')} onRetry={() => void draft.refetch()} />
        ) : !issued && draft.isPending ? <ListState variant="loading" rows={2} /> : !issued ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t('subcontract.lines.empty', 'No BoQ lines issued')}</p>
            {draftLines.length > 0 ? (
              <div data-testid="subcontract-draft-lines" className="flex flex-col gap-2">
                <p className="text-sm text-muted-foreground">
                  {t('subcontract.lines.draftCount', '{{count}} draft lines, not yet issued. Issuing freezes revision 1.', { count: draftLines.length })}
                </p>
                {canEditLines && (
                  <div className="flex gap-2">
                    <Button variant="primary" size="sm" onClick={() => setConfirmIssue(true)}>
                      {t('subcontract.lines.issue', 'Issue lines')}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('subcontract.lines.emptyHint', 'Set the BoQ lines this purchase order covers, then issue them to freeze revision 1.')}
              </p>
            )}
          </div>
        ) : (() => {
          const columns: Column<SubcontractPoPositionRow>[] = [
            {
              key: 'line', header: t('subcontract.col.line', 'Line'), kind: 'primary', rowHeader: true, keepWhenBlank: true,
              cell: (r) => <span><span className="record-id font-semibold text-foreground">{r.item_code}</span><span className="ml-2 text-muted-foreground">{r.description}</span></span>,
            },
            { key: 'unit', header: t('subcontract.col.unit', 'Unit'), keepWhenBlank: true, cell: (r) => r.unit },
            { key: 'rate', header: t('subcontract.col.rate', 'Rate'), kind: 'money', align: 'num', keepWhenBlank: true, cell: (r) => formatCurrency(r.rate, currency) },
            { key: 'po', header: t('subcontract.col.po', 'PO qty'), kind: 'number', align: 'num', keepWhenBlank: true, cell: (r) => num(r.po_qty) },
            { key: 'verified', header: t('subcontract.col.verified', 'Verified'), kind: 'number', align: 'num', keepWhenBlank: true, cell: (r) => num(r.verified) },
            { key: 'billed', header: t('subcontract.col.billed', 'Billed'), kind: 'number', align: 'num', keepWhenBlank: true, cell: (r) => num(r.billed) },
            { key: 'payable', header: t('subcontract.col.payable', 'Payable'), kind: 'number', align: 'num', keepWhenBlank: true, cell: (r) => <span className="font-semibold">{num(r.payable)}</span> },
            {
              key: 'notOnPo', header: t('subcontract.col.notOnPo', 'Verified, not on PO'), kind: 'number', align: 'num', keepWhenBlank: true,
              cell: (r) => {
                const days = r.verified_not_on_po > 0 && r.verified_at
                  ? Math.max(0, Math.floor((now - new Date(r.verified_at).getTime()) / DAY_MS)) : null;
                return <>{num(r.verified_not_on_po)}{days !== null && (
                  <span className="ml-2"><StatusPill variant="warn">
                    {t('subcontract.lines.notOnPoAge', { count: days, defaultValue_one: 'verified, not on PO for {{count}} day', defaultValue_other: 'verified, not on PO for {{count}} days' })}
                  </StatusPill></span>
                )}</>;
              },
            },
            { key: 'disputed', header: t('subcontract.col.disputed', 'Disputed'), kind: 'number', align: 'num', keepWhenBlank: true, cell: (r) => num(r.disputed) },
            ...(canRequestVariation ? [{
              key: 'variation', header: t('subcontract.variations.request', 'Variation'), kind: 'actions' as const, align: 'num' as const, keepWhenBlank: true,
              cell: (r: SubcontractPoPositionRow) => (
                <div className="flex flex-wrap justify-end gap-1.5">
                  <Button variant="ghost" size="sm" aria-label={rowActionName(t('subcontract.variations.preWorkAction', 'Pre-work'), r.item_code, r.description)} onClick={() => setVariation({ row: r, origin: 'pre_work' })}>
                    {t('subcontract.variations.preWorkAction', 'Pre-work')}
                  </Button>
                  {r.verified_not_on_po > 0 && <Button variant="outline" size="sm" aria-label={rowActionName(t('subcontract.variations.postWorkAction', 'Post-work'), r.item_code, r.description)} onClick={() => setVariation({ row: r, origin: 'post_work' })}>
                    {t('subcontract.variations.postWorkAction', 'Post-work')}
                  </Button>}
                </div>
              ),
            }] : []),
          ];
          return (
            <DataTable<SubcontractPoPositionRow>
              embedded
              sortable={false}
              rows={rows}
              columns={columns}
              rowKey={(r) => r.boq_item_id}
              tableId="subcontract-lines"
              accessibleName={t('subcontract.lines.title', 'Subcontract BoQ lines')}
              totals={[
                {
                  key: 'billedTotal', label: t('subcontract.lines.billedTotal', 'Billed value'),
                  values: { payable: <b data-testid="subcontract-billed-total" className="tabular tabular-nums">{billedKnown ? formatCurrency(billedTotal, currency) : dash}</b> },
                },
                {
                  key: 'billLinesTotal', label: t('subcontract.lines.billLinesTotal', 'Bill lines total'),
                  values: { payable: <b data-testid="subcontract-bill-lines-total" className="tabular tabular-nums">{billedKnown ? formatCurrency(billedTotal, currency) : dash}</b> },
                },
              ]}
            />
          );
        })()}

        {exceptionRows.length > 0 && (
          <StatusNotice tone="warning" flow data-testid="subcontract-cap-exceptions" role="status" className="text-foreground">
            <p className="font-semibold">{t('subcontract.exceptions.title', 'Bills the cap could not check')}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {exceptionRows.map((e) => (
                <li key={e.invoice_id} className="flex flex-wrap items-center gap-2">
                  <span>
                    <span className="record-id text-foreground">{e.number}</span> ({formatCurrency(e.amount, currency)}): {reasonLabel(e.reason)}
                  </span>
                  {e.reason === 'no_lines' && canEditLines && (
                    <Button variant="outline" size="sm" onClick={() => setAttribute(e)}>
                      {t('subcontract.exceptions.attribute', 'Attribute lines')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </StatusNotice>
        )}

        {issued && (
          <div className="flex flex-col gap-1.5" data-testid="subcontract-acceptances">
            <p className="text-sm font-semibold text-muted-foreground">{t('subcontract.acceptance.title', 'Acceptances')}</p>
            {acceptances.isPending ? (
              <ListState variant="loading" rows={1} />
            ) : acceptances.isError ? (
              <ListState variant="error" title={t('subcontract.acceptance.loadError', 'The acceptances could not be loaded.')}
                onRetry={() => void acceptances.refetch()} retryLabel={t('subcontract.lines.retry', 'Retry')} />
            ) : (acceptances.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('subcontract.acceptance.empty', 'No acceptances recorded')}</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {(acceptances.data ?? []).map((a) => {
                  const isDraft = a.status === 'Draft';
                  return (
                    <FramedListItem key={a.id} compact className="text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold tabular">{formatDay(a.acceptance_date)}</span>
                        <StatusPill record="acceptance" state={a.status} />
                        <span className="text-sm text-muted-foreground">
                          {a.document_id ? <>{t('subcontract.acceptance.documentLabel', 'Signed document:')} <ProjectDocumentLink documentId={a.document_id} documents={documents.data ?? []} /></>
                            : t('subcontract.acceptance.noDocument', 'No signed document linked')}
                        </span>
                        {a.status === 'Confirmed' && a.confirm_basis === 'sole_operator' && (
                          <span className="text-sm text-muted-foreground">{t('subcontract.acceptance.soleOperator', 'Confirmed by the only active member')}</span>
                        )}
                      </div>
                      {isDraft && (
                        <div className="flex flex-wrap gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => setAcceptance({ draft: a })}>
                            {t('subcontract.acceptance.review', 'Review draft')}
                          </Button>
                        </div>
                      )}
                    </FramedListItem>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {issued && <PoVariationsList readOnly={readOnly} poId={poId} projectId={projectId} currency={currency} />}
      </CardPad>

      <ConfirmDialog
        open={confirmIssue}
        title={t('subcontract.lines.issueTitle', 'Issue BoQ lines?')}
        description={t('subcontract.lines.issueBody', 'Issuing freezes revision 1 of this purchase order. Later changes go through a variation.')}
        confirmLabel={t('subcontract.lines.issueConfirm', 'Issue')}
        loading={mutations.issuePoLines.isPending}
        onCancel={() => setConfirmIssue(false)}
        onConfirm={() => void mutations.issuePoLines.mutateAsync().then(
          () => { setConfirmIssue(false); toast(t('subcontract.lines.issued', 'BoQ lines issued'), undefined, 'success'); },
          (err: unknown) => { setConfirmIssue(false); fail(err); },
        )}
      />
      {editing && (
        <SubcontractLinesEditor projectId={projectId} initial={draftLines} currency={currency}
          draftRead={{ isPending: draft.isPending, isError: draft.isError, onRetry: () => void draft.refetch() }}
          onClose={() => setEditing(false)}
          onSave={(lines, openedLineIds) => mutations.setPoLines.mutateAsync({ lines, openedLineIds })} />
      )}
      {acceptance && (
        <SubcontractAcceptanceModal
          rows={rows}
          acceptances={acceptances.data ?? []}
          documents={documents.data ?? []}
          draft={acceptance.draft}
          today={orgToday}
          onClose={() => setAcceptance(null)}
          preparedByMe={Boolean(currentUserId) && acceptance.draft?.prepared_by === currentUserId}
          canConfirm={may('confirm', 'subcontractAcceptance')}
          soleOperator={needsMembers && users.isPending ? null : soleOperator}
          onSave={async (input) => { await mutations.prepareAcceptance.mutateAsync(input); toast(t('subcontract.acceptance.prepared', 'Acceptance saved as a draft'), undefined, 'success'); }}
          onConfirm={async (id) => { await mutations.confirmAcceptance.mutateAsync(id); toast(t('subcontract.acceptance.confirmed', 'Acceptance confirmed'), undefined, 'success'); }}
          onWithdraw={async (id) => { await mutations.withdrawAcceptance.mutateAsync(id); toast(t('subcontract.acceptance.withdrawn', 'Acceptance withdrawn'), undefined, 'success'); }}
          onError={fail}
        />
      )}
      {variation && (
        <PoVariationModal
          row={variation.row}
          origin={variation.origin}
          currency={currency}
          onClose={() => setVariation(null)}
          onSave={(input) => mutations.requestVariation.mutateAsync(input)}
          onError={fail}
        />
      )}
      {attribute && (
        <SubcontractAttributeModal rows={rows} invoice={attribute} currency={currency}
          onClose={() => setAttribute(null)}
          onSave={(lines) => mutations.attributeBillLines.mutateAsync({ invoiceId: attribute.invoice_id, lines })} />
      )}
    </Card>
  );
};
