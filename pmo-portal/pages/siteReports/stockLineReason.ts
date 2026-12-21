import type { DsrStockLine } from '@/src/lib/db/dsrStockIssue';
import type { StockPreviewBlockedLine } from './stockPreview';

/** The plain-words reason for a flagged line (#2676 FR-DRS-031). A failed line shows the engine's reason code as written by the database. */
export function stockLineReason(t: (k: string, o?: Record<string, unknown>) => string, l: DsrStockLine, location: string | null): string {
  switch (l.state) {
    case 'short': return t('stock.reason.short', { n: l.shortBy ?? '', location: location ?? '' });
    case 'no_location': return t('stock.reason.noLocation');
    case 'no_work_item': return t('stock.reason.noWorkItem');
    case 'failed': return t('stock.reason.failed', { reason: l.reason ?? '' });
    case 'not_stocked': return t('stock.reason.notStocked');
    default: return '';
  }
}

/** Why a material line will not post a stock issue before validation; the same prerequisites the database will apply. */
export function stockPreviewReason(t: (k: string, o?: Record<string, unknown>) => string, l: StockPreviewBlockedLine, location: string | null): string {
  switch (l.reason) {
    case 'short': return t('stock.preview.reason.short', { n: l.shortBy ?? '', location: location ?? '' });
    case 'no_location': return t('stock.preview.reason.noLocation');
    case 'no_work_item': return t('stock.preview.reason.noWorkItem');
    case 'project_not_ongoing': return t('stock.preview.reason.projectNotOngoing');
    case 'not_stocked': return t('stock.preview.reason.notStocked');
    default: return '';
  }
}

/** The specific prerequisite to fix for a material line that will not post a stock issue. */
export function stockPreviewFix(t: (k: string, o?: Record<string, unknown>) => string, l: StockPreviewBlockedLine, location: string | null): string {
  switch (l.reason) {
    case 'short': return t('stock.preview.fix.short', { n: l.shortBy ?? '', unit: l.unit, location: location ?? '' });
    case 'no_location': return t('stock.preview.fix.noLocation');
    case 'no_work_item': return t('stock.preview.fix.noWorkItem');
    case 'project_not_ongoing': return t('stock.preview.fix.projectNotOngoing');
    case 'not_stocked': return t('stock.preview.fix.notStocked');
    default: return '';
  }
}
