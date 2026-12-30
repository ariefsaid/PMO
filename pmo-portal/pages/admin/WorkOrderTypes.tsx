import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import SettingsListEditor from './SettingsListEditor';
import { useSiteReportList, useSiteReportListMutations } from '@/src/hooks/useSiteReportLists';

/**
 * Administration › Project setup › Work orders › Work order types (#3952, migration 3183): the types a work order can carry.
 * An Admin adds, renames and archives or restores. Archiving hides a type from new work orders; a work order that already
 * names it keeps it. Admin-only via `can('manage', 'workOrderTypes')` (UX); the Admin-only row rules are the authority.
 */
function TypeEditor({ canManage, onDirtyChange }: { canManage: boolean; onDirtyChange: (dirty: boolean) => void }) {
  const { t } = useTranslation('administration');
  const query = useSiteReportList('work-order-type');
  const mutations = useSiteReportListMutations('work-order-type');
  return <SettingsListEditor query={query} mutations={mutations} kind="work-order-type" canManage={canManage} onDirtyChange={onDirtyChange}
    addLabel={t('admin.workOrderTypes.addLabel', 'New work order type')}
    saved={t('admin.workOrderTypes.saved', 'List saved')}
    duplicate={t('admin.workOrderTypes.duplicate', 'That name is already in the list')}
    loadError={t('admin.workOrderTypes.loadError', 'The list could not be loaded.')} />;
}

const WorkOrderTypes: React.FC = () => {
  const { t } = useTranslation('administration');
  const canManage = usePermission()('manage', 'workOrderTypes');
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((next: boolean) => setDirty(next), []);
  const wasAllowed = useRef(false);
  if (canManage) wasAllowed.current = true;
  if (!wasAllowed.current || (!canManage && !dirty)) return null;
  const title = t('admin.workOrderTypes.title', 'Work order types');
  return (
    <section id="work-order-types" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="work-order-types-heading">
      <div>
        <h2 id="work-order-types-heading" className="text-group font-semibold tracking-[-0.01em]">{title}</h2>
        <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('admin.workOrderTypes.helper', 'The types a work order can have. Archiving hides a type from new work orders; work orders that already use it keep it.')}</p>
      </div>
      <div className="grid min-w-0 gap-6">
        <TypeEditor canManage={canManage} onDirtyChange={onDirtyChange} />
      </div>
    </section>
  );
};
export default WorkOrderTypes;
