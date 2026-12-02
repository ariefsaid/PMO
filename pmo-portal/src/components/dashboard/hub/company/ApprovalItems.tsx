import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/ui/icons';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { approvalItem } from './approvalItem';
import { StatusPill } from '@/src/components/ui/StatusPill';
import { ONE_LINE_ROW } from '@/src/components/dashboard/DashParts';

/** The first approvals as rows inside "Waits on you" (they render as list items of its list). */
export const ApprovalItems: React.FC<{
  entries?: ApprovalPopulationEntry[];
  limit?: number;
  /** Kinds still loading, each one row ("Purchases: Loading…"). */
  pendingLabels?: string[];
  /** The organisation's currency: an amount in another one is named by its code. */
  home?: string;
}> = ({ entries = [], limit = 4, pendingLabels = [], home }) => {
  const { t } = useTranslation('dashboard');
  const translate = (key: string, fallback: string, options?: Record<string, unknown>) => t(key, { defaultValue: fallback, ...(options ?? {}) });
  return (
    <>
      {entries.slice(0, limit).map((entry) => {
        const item = approvalItem(entry, translate, undefined, home);
        const waited = item.days === null ? null : item.days === 0 ? t('home.waitingSinceToday', 'waiting since today')
          : t('home.waitingDays', { count: item.days, defaultValue_one: 'waiting {{count}} day', defaultValue_other: 'waiting {{count}} days' });
        // One line: what, how long it has waited (amber from a week), the amount. Who asked is on hover and read aloud.
        const days = item.days === null ? null : item.days === 0 ? t('home.waitedToday', 'Today') : t('home.waitedDays', { count: item.days, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' });
        const detail = [item.who, waited].filter(Boolean).join(' · ');
        return (
          <li key={item.key} data-testid="approval-item">
            <Link to={item.href} title={detail || undefined} className={ONE_LINE_ROW}>
              <span className="min-w-0 truncate text-control font-medium max-[479px]:whitespace-normal">{item.what}{detail && <span className="sr-only">{` ${detail}`}</span>}</span>
              {days ? <StatusPill aria-hidden variant={item.days !== null && item.days >= 7 ? 'warn' : 'neutral'} className="tabular">{days}</StatusPill> : <span />}
              <span className="text-right text-control tabular">{item.amount ?? <span className="text-muted-foreground">—</span>}</span>
              <Icon name="chev" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        );
      })}
      {pendingLabels.map((label) => <li key={label} role="status" className="py-2.5 text-control text-muted-foreground">{label}: {t('common:loading', 'Loading…')}</li>)}
    </>
  );
};
