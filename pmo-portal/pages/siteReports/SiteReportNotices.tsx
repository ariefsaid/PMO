import React from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionSurface } from '@/src/components/blocks/DecisionNotice';
import { Icon } from '@/src/components/blocks/Icon';
import { formatDecisionDateTime } from '@/src/lib/format';
import type { CheckerNotice } from './siteReportCheck';
import type { HistoryEntry } from './siteReportHistory';

const when = (at: string): string => { const d = new Date(at); return Number.isFinite(d.getTime()) ? formatDecisionDateTime(d) : ''; };

/**
 * The reason a report came back, directly under the header and above the lines (REQ-21, sr-returned). It names the person, the time and the reason,
 * stays until the author sends the report again, and is a status notice, so a screen reader reads it when the page opens.
 */
export const ReturnNotice: React.FC<{ person: string | null; at: string | null; reason: string | null; toAuthor: boolean }> = ({ person, at, reason, toAuthor }) => {
  const { t } = useTranslation('siteReport');
  const name = person ?? t('holder.someone', 'Someone');
  return (
    <DecisionSurface tone="waiting" role="status" data-testid="dsr-returned" className="flex items-start gap-3">
      <Icon name="back" aria-hidden className="mt-0.5 size-[17px] shrink-0 [color:hsl(var(--warning-icon))]" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-foreground">
          {toAuthor ? t('returned.titleToYou', { defaultValue: '{{name}} returned this report to you', name }) : t('returned.title', { defaultValue: '{{name}} returned this report to the author', name })}
        </p>
        {reason && <p className="break-words text-foreground">“{reason}”</p>}
        {at && <p className="text-muted-foreground sm:hidden">{when(at)}</p>}
      </div>
      {at && <span className="hidden shrink-0 text-muted-foreground sm:inline">{when(at)}</span>}
    </DecisionSurface>
  );
};

/** The checker's changes for the validator, and for the author after a return: who, when, how many lines and the checker's own reason (REQ-17, REQ-18). */
export const CheckerChangesNotice: React.FC<{ notice: CheckerNotice; person: string | null }> = ({ notice, person }) => {
  const { t } = useTranslation('siteReport');
  const name = person ?? notice.actorName ?? t('holder.someone', 'Someone');
  return (
    <DecisionSurface tone="neutral" role="status" data-testid="dsr-checker-notice" className="mb-3 flex items-start gap-3">
      <Icon name="pencil" aria-hidden className="mt-0.5 size-[17px] shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-foreground">
          {notice.changed === 0
            ? t('check.noticeNone', { defaultValue: '{{name}} checked the report and changed nothing', name })
            : t('check.notice', { defaultValue: '{{name}} changed {{changed}} of {{total}} lines', name, changed: notice.changed, total: notice.total })}
        </p>
        {notice.reason && <p className="break-words text-foreground">“{notice.reason}”</p>}
        <p className="text-muted-foreground sm:hidden">{when(notice.at)}</p>
      </div>
      <span className="hidden shrink-0 text-muted-foreground sm:inline">{when(notice.at)}</span>
    </DecisionSurface>
  );
};

/** The history, newest first: the person, the time and each earlier and new value. It holds no rate and no amount (REQ-17). */
export const HistoryList: React.FC<{ entries: HistoryEntry[] }> = ({ entries }) => (
  <ol className="divide-y divide-border" data-testid="dsr-history">
    {entries.map((e) => (
      <li key={e.key} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <span className="tabular-nums text-muted-foreground">{when(e.at)}</span>
        <div className="min-w-0">
          <p className="font-medium text-foreground">{e.title}</p>
          {e.lines.map((line) => <p key={line} className="break-words text-muted-foreground">{line}</p>)}
        </div>
      </li>
    ))}
  </ol>
);
