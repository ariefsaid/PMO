import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { useWorkOrderClientMaterial } from '@/src/hooks/useClientRequisitions';
import { useWorkOrderEquipment } from '@/src/hooks/useEquipment';
import { useConsumablePlan } from '@/src/hooks/useUsageStandards';
import { goToMaterialPart, MATERIAL_SECTION } from './materialSections';

interface Props {
  workOrderId: string;
  /** The page's own gates: a section the person does not see has no link. */
  showStock: boolean;
  showClient: boolean;
}

/**
 * #3853: the sections of the Materials tab, each with the count that section already holds, so client material at the end is one
 * press away. The hooks are the sections' own, so the counts add no read. A count still loading or failed leaves the plain name.
 */
export const MaterialIndex: React.FC<Props> = ({ workOrderId, showStock, showClient }) => {
  const { t } = useTranslation('workOrders');
  const plan = useConsumablePlan(showStock ? workOrderId : undefined).data;
  const equipment = useWorkOrderEquipment(workOrderId).data;
  const client = useWorkOrderClientMaterial(workOrderId, showClient).data;
  const open = client?.requisitions.filter((r) => r.status === 'open').length ?? 0;

  const links = [
    ...(showStock ? [
      { id: MATERIAL_SECTION.stock, text: t('materialIndex.stock', 'Stock') },
      { id: MATERIAL_SECTION.consumables, text: plan
        ? t('materialIndex.consumables', { count: plan.noStandard.length, defaultValue: 'Consumables · {{count}} without standard' })
        : t('materialIndex.consumablesName', 'Consumables') },
    ] : []),
    { id: MATERIAL_SECTION.equipment, text: equipment
      ? t('materialIndex.equipment', 'Equipment · {{n}}', { n: `${equipment.rows.length}${equipment.truncated ? '+' : ''}` })
      : t('materialIndex.equipmentName', 'Equipment') },
    ...(showClient ? [{ id: MATERIAL_SECTION.client, text: !client ? t('materialIndex.clientName', 'Client material')
      : client.requisitions.length === 0 ? t('materialIndex.clientNone', 'Client material · 0')
        : t('materialIndex.clientOpen', { count: open, defaultValue: 'Client material · {{count}} open' }) }] : []),
  ];
  return (
    <nav aria-label={t('materialIndex.label', 'Sections of this tab')} className="flex flex-wrap gap-2" data-testid="wo-material-index">
      {links.map((link) => (
        <Button key={link.id} variant="outline" size="sm" className="rounded-full text-primary-text" onClick={() => goToMaterialPart(document.getElementById(link.id))}>{link.text}</Button>
      ))}
    </nav>
  );
};
