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
import { overBudget, type Bullet, type BulletTone } from './homeHealth';
import { HealthBars, HealthFacts, HealthStatus } from './HealthParts';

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
  /** Active projects in all, for the count line; undefined while unknown. */
  total?: number;
  /** A secondary figure beside the title (the director's Known margin). */
  headerFigure?: React.ReactNode;
  className?: string;
}> = ({ rows, delivery, pending, error, retry, budgetLinkOnOverBudget = false, total, headerFigure, className }) => {
  const { t, i18n } = useTranslation('dashboard');
  const { t: ts } = useTranslation('status');
  const phoneRow = i18n.language?.toLowerCase().startsWith('id') ? PHONE_ROW_LONG : PHONE_ROW;
  const money = (amount: number, currency: string) => formatTileMoney(amount, currency) ?? '';
  // The link names no count: the rows are active projects, the list it opens is every project.
  const allLabel = t('home.allProjectsBare', 'All projects');
  return (
    <Card data-testid="project-health" className={cn('flex flex-col', className)}>
      <CardHead level={2} actions={<CardLink to="/projects">{allLabel}</CardLink>} subline={!pending && !error && (rows.length > 0 || headerFigure) ? <span className="block text-control text-muted-foreground tabular">{rows.length > 0 && (total === undefined ? t('home.healthCountBare', { count: rows.length, defaultValue_one: '{{count}} project, worst first', defaultValue_other: '{{count}} projects, worst first' }) : t('home.healthCount', '{{count}} of {{total}} active projects, worst first', { count: rows.length, total }))}{headerFigure && <span className="block">{headerFigure}</span>}</span> : undefined}>{t('home.projectHealth', 'Project health')}</CardHead>
      <div className="flex-1 px-[var(--panel-inset)] pb-2">
        {pending ? <ListState variant="loading" shape="rows" rows={5} className={phoneRow} />
          : error ? <ListState variant="error" section={t('home.projectHealth', 'Project health')} onRetry={retry} quiet />
            : rows.length === 0 ? <p className="pb-2 text-control text-muted-foreground">{t('home.noActiveProjects', 'No active projects.')}</p>
              : (
                <ul className="divide-y divide-border">
                  {rows.map((row) => {
                    const deliveredPct = delivery?.[row.id] ?? null;
                    const href = budgetLinkOnOverBudget && overBudget(row)
                      ? `/projects/${row.id}/budget`
                      : `/projects/${row.id}`;
                    const name = projectDisplayName(row);
                    return (
                      <li key={row.id}>
                        <Link to={href} title={name !== row.name ? row.name : undefined} className="grid gap-y-1 py-4 text-foreground hover:bg-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                          <span className="flex min-w-0 items-start justify-between gap-3">
                            <span className="min-w-0 break-words text-control font-medium">{name}</span>
                            <span className="shrink-0"><HealthStatus row={row} real={<StatusPill wrap={false} variant={toneVariant(statusTone('project', row.status) === 'exception' ? 'exception' : 'neutral')}>{statusLabel('project', row.status, ts)}</StatusPill>} /></span>
                          </span>
                          {row.status === 'Won, Pending KoM' && <span className="text-control text-muted-foreground">{ts('project.kickoffDetail', 'Waiting for kickoff')}</span>}
                          <HealthFacts row={row} />
                          <span className="mt-1 grid gap-1">
                            <HealthBars row={row} deliveredPct={deliveredPct} />
                            {row.contract_value != null && <span className="text-control tabular text-muted-foreground">{t('home.contractShort', 'Contract {{amount}}', { amount: money(row.contract_value, row.currency) })}</span>}
                          </span>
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
