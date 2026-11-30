import React, { useContext, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useWaitingForYouCount } from '@/src/hooks/useWaitingForYouCount';
import { useAfterFirstData } from './afterFirstDataContext';

/**
 * The Approvals badge shows ONE number from ONE read (`my_waiting_for_you_count`, 2838): the database
 * sums the same population the Approvals inbox builds from its list reads, so the badge no longer
 * downloads the lists behind it. While the count refreshes, keep the last complete count for this
 * signed-in user and role until the next complete read replaces it; a failed read never shows as the
 * total. The count moves with the lists' own invalidations (a decision taken, a request submitted),
 * so it can never quietly disagree with a refreshed inbox.
 */
const LiveCount: React.FC<{ badge: boolean }> = ({ badge }) => {
  const { t } = useTranslation();
  const auth = useContext(AuthContext);
  const currentUser = auth?.currentUser;
  const role = auth?.role ?? null;
  const { effectiveRole } = useEffectiveRole();
  const scopeKey = JSON.stringify([currentUser?.org_id ?? null, currentUser?.id ?? null, role, effectiveRole]);
  const count = useWaitingForYouCount();
  const [retained, setRetained] = useState<{ scope: string; count: number } | null>(null);
  useEffect(() => {
    setRetained((current) => current?.scope === scopeKey ? current : null);
  }, [scopeKey]);
  useEffect(() => {
    if (currentUser && role && count.data !== undefined) setRetained({ scope: scopeKey, count: count.data });
  }, [currentUser, role, scopeKey, count.data]);

  const visibleCount = count.data !== undefined ? count.data : retained?.scope === scopeKey ? retained.count : null;
  if (visibleCount === null) return null;

  return (
    <span className={badge ? 'absolute -right-3 -top-1.5 inline-flex' : 'ml-auto inline-flex shrink-0 items-center gap-1.5'}>
      <span
        className={badge
          ? 'tabular inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.6875rem] font-semibold leading-4 text-primary-foreground'
          : 'tabular text-support text-muted-foreground'}
        aria-hidden="true"
      >
        {visibleCount}
      </span>
      <span className="sr-only">
        , {t('shell.rail.approvalsCountSuffix', '{{count}} pending', { count: visibleCount })}
      </span>
    </span>
  );
};

export const ApprovalsNavCount: React.FC<{ badge?: boolean }> = ({ badge = false }) => {
  const auth = useContext(AuthContext);
  // The read behind the number starts after the opening screen's data; until then there is no badge (it shows a moment later).
  const afterFirstData = useAfterFirstData();
  // A bare render (no signed-in person) has nothing to count.
  if (!afterFirstData || !auth?.currentUser || !auth.role) return null;
  return <LiveCount badge={badge} />;
};
