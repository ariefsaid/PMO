import { WithheldPrice } from '@/src/components/ui/WithheldPrice';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/ui';
import { formatCurrency } from '@/src/lib/format';
import { CanWrite } from '@/src/auth/usePermission';
import { useImprestOpenRequests } from '@/src/hooks/useImprest';
import { OPEN_REQUEST_LIMIT } from '@/src/lib/db/imprest';
import { foldRequests, seedFromRequests, type PlanSeedLine } from '@/src/lib/imprest/planSeed';
import { FLOAT_OPEN_REQUESTS_ID, floatOpenRequestsCollection } from './imprestCollections';
import { RecordCollection } from '../lists/RecordCollection';

/**
 * Open purchase requests of this site's project, beside the monthly plan (cash-advance-estimate, FR-CAE-001..006): a read-only
 * suggestion of what is about to be bought, by purpose and work order. Nothing here writes; "Start the plan from these" only
 * fills the plan editor, which saves through the existing plan path.
 */
export const OpenRequestsSection: React.FC<{ floatId: string; currency: string; onStartPlan: (lines: PlanSeedLine[]) => void }> = ({ floatId, currency, onStartPlan }) => {
  const { t } = useTranslation();
  const maySeePrices = useMaySeePrices();
  const q = useImprestOpenRequests(floatId);
  const requests = useMemo(() => foldRequests(q.data?.rows ?? []), [q.data]);
  const seed = useMemo(() => seedFromRequests(requests, currency), [requests, currency]);
  const pricesHidden = !maySeePrices || requests.some((request) => request.total === null || request.lines.some((line) => line.amount === null));
  const money = (v: number | null, cur: string) => (pricesHidden || v === null ? '—' : formatCurrency(Number(v), cur));
  const reason = pricesHidden
    ? t('imprest:open.noPrices', 'Add the lines yourself in the plan.')
    : seed.lines.length === 0
      ? t('imprest:open.nothingToStart', 'To start a plan, a request needs a purpose and a visible total above zero in {{currency}}.', { currency })
      : null;

  return (
    <div data-testid="open-requests">
        <RecordCollection
          id={FLOAT_OPEN_REQUESTS_ID}
          title={t('imprest:open.title', 'Open purchase requests')}
          rows={requests}
          {...floatOpenRequestsCollection(t, requests, money)}
          defaultGroup="purpose"
          exportEntity={t('imprest:open.title', 'Open purchase requests')}
          primaryAction={requests.length > 0 && (
            <CanWrite entity="imprestPlan" action="create">
              <Button variant="outline" size="sm" disabled={reason !== null} onClick={() => onStartPlan(seed.lines)}>
                {t('imprest:open.startPlan', 'Start the plan from these')}
              </Button>
            </CanWrite>
          ) || undefined}
          headerSecondaryActions={
            <p className="text-control text-muted-foreground">{t('imprest:open.source', 'Project requests for planning, not float expenditure.')}</p>
          }
          rowKey={(r) => r.id}
          loading={q.isPending}
          isError={q.isError}
          onRetry={() => void q.refetch()}
          errorTitle={t('imprest:open.error', "Couldn't load the open purchase requests")}
          emptyTitle={t('imprest:open.emptyTitle', 'No open purchase requests')}
          emptySub={t('imprest:open.empty', "No open purchase requests on this site's project. Project members raise one under Procurement, and it shows here until it is ordered.")}
          footer={(
            <>
              {reason && <div className="px-[var(--panel-inset)] pt-2 text-control text-muted-foreground" data-testid="open-requests-reason">{pricesHidden && <WithheldPrice />}{reason}</div>}
              {!reason && seed.skipped > 0 && (
                <p className="px-[var(--panel-inset)] pt-2 text-control text-muted-foreground" data-testid="open-requests-skipped">
                  {t('imprest:open.skipped', '{{count}} request(s) with no purpose, no visible price or another currency are not counted in the plan.', { count: seed.skipped })}
                </p>
              )}
              {q.data?.truncated && <p role="status" className="px-[var(--panel-inset)] pt-2 text-control text-muted-foreground">
                {t('imprest:open.truncated', 'Showing the first {{count}} lines only.', { count: OPEN_REQUEST_LIMIT })}
              </p>}
            </>
          )}
        />
    </div>
  );
};
