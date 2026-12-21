import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Card, CardHead } from '@/src/components/blocks/Card';
import { cn } from '@/src/lib/ui/cn';
import { ListState } from '@/src/components/blocks/ListState';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { statusLabel, statusTone, toneVariant } from '@/src/lib/status/statusMap';
import { formatTileMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import type { AttentionProject } from '@/src/lib/db/dashboard';
import { CardLink } from './CardLink';
import { bulletFor, overBudget, overdueTaskCount, type Bullet, type BulletTone } from './homeHealth';

/** On a phone a project's row wraps to about 150px in English and 182px in Bahasa (longer fact lines): loading rows
 * hold the measured pitch of the language on screen so the page does not jump when the rows land. */
const PHONE_ROW = 'max-[899px]:[&_[data-skeleton-shape]>div]:min-h-[160px]';
const PHONE_ROW_LONG = 'max-[899px]:[&_[data-skeleton-shape]>div]:min-h-[182px]';

const FILL: Record<BulletTone, string> = { data: 'bg-primary-text', ahead: 'bg-warning', over: 'bg-destructive' };

/** Budget track with the spent share filled and a tick at the share delivered. The words beside it carry the values. */
export const BulletBar: React.FC<{ bullet: Bullet | null }> = ({ bullet }) => (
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
  /** A secondary figure beside the title (the director's Known margin). */
  headerFigure?: React.ReactNode;
  className?: string;
}> = ({ rows, delivery, pending, error, retry, budgetLinkOnOverBudget = false, headerFigure, className }) => {
  const { t, i18n } = useTranslation('dashboard');
  const { t: ts } = useTranslation('status');
  const phoneRow = i18n.language?.toLowerCase().startsWith('id') ? PHONE_ROW_LONG : PHONE_ROW;
  const money = (amount: number, currency: string) => formatTileMoney(amount, currency) ?? '';
  // The link names no count: the rows are active projects, the list it opens is every project.
  const allLabel = t('home.allProjectsBare', 'All projects');
  return (
    <Card data-testid="project-health" className={cn('flex flex-col', className)}>
      <CardHead level={2} actions={<span className="flex min-w-0 flex-wrap items-center justify-end gap-x-4 gap-y-1">{headerFigure}<CardLink to="/projects">{allLabel}</CardLink></span>}>{t('home.projectHealth', 'Project health')}</CardHead>
      <div className="flex-1 px-[var(--panel-inset)] pb-2">
        {pending ? <ListState variant="loading" shape="rows" rows={5} className={phoneRow} />
          : error ? <ListState variant="error" section={t('home.projectHealth', 'Project health')} onRetry={retry} quiet />
            : rows.length === 0 ? <p className="pb-2 text-control text-muted-foreground">{t('home.noActiveProjects', 'No active projects.')}</p>
              : (
                <ul className="divide-y divide-border">
                  {rows.map((row) => {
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
                        : t('home.spentOfBudgetShort', '{{spent}} of {{budget}}', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) });
                    const context = bullet && bullet.spent !== null ? t('home.spentOfBudget', '{{spent}} spent of {{budget}} budget', { spent: money(row.spent as number, currency), budget: money(row.budget as number, currency) }) : undefined;
                    const name = projectDisplayName(row);
                    return (
                      <li key={row.id}>
                        <Link to={href} title={name !== row.name ? row.name : undefined} className="grid gap-y-1 py-4 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                          <span className="flex min-w-0 items-start justify-between gap-3">
                            <span className="min-w-0 break-words text-control font-medium">{name}</span>
                            <StatusPill wrap={false} className="shrink-0" variant={toneVariant(statusTone('project', row.status) === 'exception' ? 'exception' : 'neutral')}>{statusLabel('project', row.status, ts)}</StatusPill>
                          </span>
                          {row.status === 'Won, Pending KoM' && <span className="text-control text-muted-foreground">{ts('project.kickoffDetail', 'Waiting for kickoff')}</span>}
                          <span data-testid="health-wrong" className="text-control tabular">
                            {wrong.length === 0
                              ? <span className="text-muted-foreground">{t('home.nothingOverdue', 'Nothing overdue')}</span>
                              : wrong.map((fact, index) => (
                                // The dot travels with the phrase after it, so a wrapped line never ends on a separator.
                                <React.Fragment key={fact.key}>
                                  {index > 0 && ' '}
                                  <span className="whitespace-nowrap">
                                    {index > 0 && <span aria-hidden className="text-muted-foreground">·&nbsp;</span>}
                                    <span className={fact.red ? 'text-destructive-text' : 'text-foreground'}>{fact.text}</span>
                                  </span>
                                </React.Fragment>
                              ))}
                          </span>
                          <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 text-control tabular">
                            <span title={context} className={cn(bullet?.spent == null ? 'text-muted-foreground' : 'text-foreground')}>{budgetWords}{bullet ? delivered : ''}</span>
                            {row.contract_value != null && <span className="text-muted-foreground">{t('home.contractShort', 'Contract {{amount}}', { amount: money(row.contract_value, row.currency) })}</span>}
                          </span>
                          <BulletBar bullet={bullet} />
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
