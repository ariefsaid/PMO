import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTerms } from '@/src/lib/i18n/terms';
import { useStockItems } from '@/src/hooks/useStock';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, type Column } from '@/src/components/templates/table';
import { useSectionMaterialCheck } from '@/src/hooks/useWorkOrderSectionMaterials';
import type { MaterialCheckRow } from '@/src/lib/db/workOrderSectionMaterials';

interface Props {
  workOrderId: string;
  /** code and name by section id, from the roll-up the block already holds. */
  sections: Array<{ id: string; code: string }>;
}

/**
 * The material check per section and item (FR-WOS-014): the section's plan (its allocation), what is requested on it
 * (pending, approved, fulfilled) and what remains; the same three for what is not in a section. An item whose
 * allocations exceed the work order's plan now is flagged, never rewritten. Absent entirely when the read is not
 * available or there is nothing to show; a failed read never breaks the sections block.
 */
export const SectionMaterialCheck: React.FC<Props> = ({ workOrderId, sections }) => {
  const { t } = useTranslation('workOrderSections');
  const terms = useTerms();
  const check = useSectionMaterialCheck(workOrderId);
  const [open, setOpen] = useState(false);
  const items = useStockItems(false, { enabled: open });
  const rows = check.data ?? [];
  if (check.isError) return <ListState variant="error" title={t('common:ui.listState.readError')} onRetry={() => void check.refetch()} />;
  if (check.isPending || rows.length === 0) return null;
  const itemName = (id: string) => items.data?.find((i) => i.id === id)?.name ?? '—';
  const codeOf = (id: string | null) => (id === null ? t('remainder', 'Not in a {{section}}', { section: terms.section.toLowerCase() }) : sections.find((s) => s.id === id)?.code ?? '—');
  const num = (v: number | null) => (v === null ? '—' : String(v));
  const flagged = new Set(rows.filter((r) => r.overAllocated).map((r) => r.itemId));
  const columns: Column<MaterialCheckRow>[] = [
    {
      key: 'section',
      header: terms.section,
      rowHeader: true,
      cell: (r) => <span data-testid={`wo-material-${r.sectionId === null ? 'remainder' : codeOf(r.sectionId)}-${r.itemId}`}>{codeOf(r.sectionId)}</span>,
    },
    { key: 'item', header: t('materials.item', 'Item'), keepWhenBlank: true, cell: (r) => itemName(r.itemId) },
    { key: 'plan', header: t('materials.plan', 'Plan'), align: 'num', cell: (r) => num(r.planQty) },
    { key: 'requested', header: t('materials.requested', 'Requested'), align: 'num', cell: (r) => num(r.requestedQty) },
    { key: 'remaining', header: t('materials.remaining', 'Remaining'), align: 'num', cell: (r) => num(r.remainingQty) },
  ];
  return (
    <details className="mt-4" data-testid="wo-sections-material" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-control font-medium">{t('materials.title', 'Material check')}</summary>
      <div className="mt-2">
        <DataTable<MaterialCheckRow>
          embedded
          sortable={false}
          rows={rows}
          columns={columns}
          rowKey={(r) => `${r.sectionId ?? 'none'}-${r.itemId}`}
          tableId="work-order-section-material"
          accessibleName={t('materials.title', 'Material check')}
        />
        {flagged.size > 0 && (
          <p role="status" className="mt-2 text-control text-warning-foreground" data-testid="wo-material-over-allocated">
            {t('materials.overAllocated', '{{items}} is allocated above the work-order plan.', { items: [...flagged].map(itemName).join(', ') })}
          </p>
        )}
      </div>
    </details>
  );
};
