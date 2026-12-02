import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/ui/Card';
import { cn } from '@/src/components/ui/cn';
import { ListState } from '@/src/components/ui/ListState';
import { StatusPill } from '@/src/components/ui/StatusPill';
import { statusLabel, statusTone, toneVariant } from '@/src/lib/status/statusMap';
import { formatTileMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { CardLink } from './OverviewCards';
import { bulletFor, overBudget, overdueTaskCount, type Bullet, type BulletTone } from './homeHealth';

/** On a phone a project's row wraps to about 150px in English and 182px in Bahasa (longer fact lines): loading rows
 * hold the measured pitch of the language on screen so the page does not jump when the rows land. */
const PHONE_ROW = 'max-[899px]:[&_[data-skeleton-shape]>div]:min-h-[160px]';
const PHONE_ROW_LONG = 'max-[899px]:[&_[data-skeleton-shape]>div]:min-h-[182px]';

const FILL: Record<BulletTone, string> = { data: 'bg-chart-1', ahead: 'bg-warning', over: 'bg-destructive' };

/** Budget track with the spent share filled and a tick at the share delivered. The words beside it carry the values. */
const BulletBar: React.FC<{ bullet: Bullet | null }> = ({ bullet }) => (
  <span aria-hidden data-testid="health-bullet" data-tone={bullet?.tone} className={cn('relative block h-2 w-full rounded-full', bullet?.spent == null ? 'border border-dashed border-input' : 'bg-muted')}>
    {bullet?.spent != null && <span className={cn('absolute inset-y-0 left-0 rounded-full', FILL[bullet.tone])} style={{ width: `${Math.min(1, bullet.spent) * 100}%` }} />}
    {bullet?.delivered != null && <span data-testid="health-delivered-tick" className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: `${bullet.delivered * 100}%` }} />}
  </span>
);

/**
 * Project health: one row per project, worst first. What is wrong in words (non-zero only; overdue and late in red),
 * then budget against actual spending as a bullet bar with the share delivered marked.
 */
export const ProjectHealthCard: React.FC<{
  rows: AttentionProject[];
  delivery: Record<string, number> | undefined;
  pending: boolean;
  error: boolean;
  retry: () => void;
  budgetLinkOnOverBudget?: boolean;
  className?: string;
}> = ({ rows, delivery, pending, error, retry, budgetLinkOnOverBudget = false, className }) => {
  const { t, i18n } = useTranslation('dashboard');
  const { t: ts } = useTranslation('status');
  const phoneRow = i18n.language?.toLowerCase().startsWith('id') ? PHONE_ROW_LONG : PHONE_ROW;
  const money = (amount: number, currency: string) => formatTileMoney(amount, currency) ?? '';
  // The link names no count: the rows are active projects, the list it opens is every project.
  const allLabel = t('home.allProjectsBare', 'All projects');
  return (
    <Card data-testid="project-health" className={cn('flex flex-col', className)}>
      <CardHead level={2} actions={<CardLink to="/projects">{allLabel}</CardLink>}>{t('home.projectHealth', 'Project health')}</CardHead>
      <div className="flex-1 px-[var(--panel-inset)] pb-2">
        {pending ? <ListState variant="loading" shape="rows" rows={5} className={phoneRow} />
          : error ? <ListState variant="error" title={t('home.projectsError', "Couldn't load projects")} onRetry={retry} quiet />
            : rows.length === 0 ? <p className="pb-2 text-control text-muted-foreground">{t('home.noActiveProjects', 'No active projects.')}</p>
              : (
                <ul className="divide-y divide-border">
                  {rows.map((row, rowIndex) => {
                    const tasks = overdueTaskCount(row);
                    const wrong = [
                      tasks ? { key: 'tasks', red: true, text: t('home.mobileTasksOverdue', { count: tasks, defaultValue_one: '{{count}} task overdue', defaultValue_other: '{{count}} tasks overdue' }) } : null,
                      row.overdue_milestones > 0 ? { key: 'phases', red: true, text: t('home.mobilePhasesLate', { count: row.overdue_milestones, defaultValue_one: '{{count}} phase late', defaultValue_other: '{{count}} phases late' }) } : null,
                      row.overdue_invoices > 0 ? { key: 'invoices', red: true, text: t('home.mobileInvoicesOverdue', { count: row.overdue_invoices, defaultValue_one: '{{count}} invoice overdue', defaultValue_other: '{{count}} invoices overdue' }) } : null,
                      overBudget(row) ? { key: 'budget', red: true, text: t('home.overBudget', 'Over budget') } : null,
                      row.waiting_approvals > 0 ? { key: 'approvals', red: false, text: t('home.mobileAwaitingApproval', { count: row.waiting_approvals, defaultValue_one: '{{count}} awaiting approval', defaultValue_other: '{{count}} awaiting approval' }) } : null,
                    ].filter((fact): fact is { key: string; red: boolean; text: string } => fact !== null);
                    const deliveredPct = delivery?.[row.id] ?? null;
                    const bullet = bulletFor(row, deliveredPct);
                    const href = budgetLinkOnOverBudget && overBudget(row)
                      ? `/projects/${row.id}/budget`
                      : `/projects/${row.id}`;
                    const currency = row.budget_currency ?? row.currency;
                    const delivered = deliveredPct === null ? '' : ` · ${t('home.deliveredPct', '{{percent}}% delivered', { percent: Math.round(deliveredPct) })}`;
                    const budgetWords = !bullet
                      ? t('home.noActiveBudget', 'No active budget')
                      : bullet.spent === null
                        ? `${t('home.noSpendingRecorded', 'No spending recorded')} · ${t('home.budgetOf', '{{amount}} budget', { amount: money(row.budget as number, currency) })}`
                        : t('home.spentOfBudget', '{{spent}} spent of {{budget}} budget', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) });
                    const name = projectDisplayName(row);
                    // One line, as in the vendored library's lists: the name, the worst fact as a coloured badge (or the
                    // status when nothing is wrong), then the budget bar and the share spent. The rest is on hover and read aloud.
                    const lead = wrong[0];
                    const facts = wrong.map((fact) => fact.text).join(' · ') || t('home.nothingOverdue', 'Nothing overdue');
                    const budgetLine = `${budgetWords}${bullet ? delivered : ''}${row.contract_value != null ? ` · ${t('home.contractShort', 'Contract {{amount}}', { amount: money(row.contract_value, row.currency) })}` : ''}`;
                    const status = statusLabel('project', row.status, ts);
                    const spentPct = bullet?.spent == null ? null : Math.round(bullet.spent * 100);
                    return (
                      <li key={row.id}>
                        <Link to={href} title={[name !== row.name ? row.name : null, status, facts, budgetLine].filter(Boolean).join('\n')} className="grid min-h-10 grid-cols-[minmax(0,1fr)_auto_5rem_2.75rem] items-center gap-x-3 py-2 text-foreground hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-[479px]:grid-cols-[minmax(0,1fr)_auto_2.75rem] max-[479px]:[&>[data-testid=health-bullet]]:hidden">
                          <span className="min-w-0 truncate text-control font-medium max-[479px]:whitespace-normal">{name}</span>
                          {lead
                            ? <StatusPill aria-hidden wrap={false} variant={lead.red && rowIndex === 0 ? 'overdue' : lead.red ? 'warn' : 'neutral'} className="tabular">{lead.text}</StatusPill>
                            : <StatusPill aria-hidden wrap={false} variant={toneVariant(statusTone('project', row.status) === 'exception' ? 'exception' : 'neutral')}>{status}</StatusPill>}
                          <BulletBar bullet={bullet} />
                          <span className={cn('text-right text-control tabular', spentPct === null ? 'text-muted-foreground' : spentPct > 100 ? 'text-destructive-text' : 'text-foreground')}>{spentPct === null ? '—' : `${spentPct}%`}</span>
                          <span className="sr-only">{`, ${status}. `}<span data-testid="health-wrong">{facts}</span>{`. ${budgetLine}`}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
      </div>
    </Card>
  );
};
