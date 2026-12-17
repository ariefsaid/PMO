import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import type { ApprovalPopulationEntry } from '@/src/lib/selectors/approvals';
import { approvalItem } from './approvalItem';

/** The first approvals as rows inside "Waits on you" (they render as list items of its list). */
export const ApprovalItems: React.FC<{ entries: ApprovalPopulationEntry[]; limit?: number }> = ({ entries, limit = 4 }) => {
  const { t } = useTranslation('dashboard');
  const translate = (key: string, fallback: string, options?: Record<string, unknown>) => t(key, { defaultValue: fallback, ...(options ?? {}) });
  const waitText = (days: number) => days === 0 ? t('home.waitingSinceToday', 'waiting since today')
    : t('home.waitingDays', { count: days, defaultValue_one: 'waiting {{count}} day', defaultValue_other: 'waiting {{count}} days' });
  // The longest wait over every entry, not only the rows shown; an entry with no date is counted apart, never as the newest or the oldest.
  const all = entries.map((entry) => approvalItem(entry, translate));
  const dated = all.filter((item) => item.days !== null);
  const longest = dated.reduce<typeof dated[number] | null>((best, item) => (best === null || (item.days as number) > (best.days as number) ? item : best), null);
  const unknown = all.length - dated.length;
  return (
    <>
      {all.length > 1 && (longest || unknown > 0) && (
        <li data-testid="approval-longest" className="py-2 text-control text-muted-foreground">
          {longest && <span className="block break-words font-medium text-foreground">{t('home.longestWaiting', { what: longest.what, wait: waitText(longest.days as number), defaultValue: 'Longest waiting: {{what}}, {{wait}}' })}</span>}
          {unknown > 0 && <span className="block">{t('home.waitUnknownEntries', { count: unknown, defaultValue_one: '{{count}} entry has no date, so its wait is unknown', defaultValue_other: '{{count}} entries have no date, so their waits are unknown' })}</span>}
        </li>
      )}
      {entries.slice(0, limit).map((entry) => {
        const item = approvalItem(entry, translate);
        const waited = item.days === null ? t('home.waitingUnknown', 'waiting time unknown') : item.days === 0 ? t('home.waitingSinceToday', 'waiting since today')
          : t('home.waitingDays', { count: item.days, defaultValue_one: 'waiting {{count}} day', defaultValue_other: 'waiting {{count}} days' });
        return (
          <li key={item.key} data-testid="approval-item">
            <Link to={item.href} className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 py-2.5 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              <span className="min-w-0">
                <span className="block break-words text-control font-medium">{item.what}</span>
                <span className="block break-words text-control text-muted-foreground">{[item.who, waited].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="text-right text-control tabular">{item.amount ?? <span className="text-muted-foreground">—</span>}</span>
              <Icon name="chev" className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        );
      })}
      {entries.length > limit && (
        <li data-testid="approval-items-more">
          <Link to="/approvals" className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 py-2.5 text-control text-muted-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <span>{t('home.approvalsShown', { shown: limit, total: entries.length, defaultValue: 'Showing {{shown}} of {{total}}' })}</span>
            <span className="font-medium text-primary-text">{t('home.approvalsOpenAll', { count: entries.length, defaultValue_one: 'Open all {{count}} approval', defaultValue_other: 'Open all {{count}} approvals' })}</span>
          </Link>
        </li>
      )}
    </>
  );
};
