import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import SettingsListEditor from './SettingsListEditor';
import { useIncidentTypes, useIncidentTypeMutations } from '@/src/hooks/useIncidentTypes';

/**
 * Administration › Projects › Issue types: the organisation's kept list of issue types, which the issue form picks from
 * and the closing-time report groups by (migrations 1820/1821). An Admin adds, renames and archives/restores. A rename
 * carries to the issues of that type; archiving hides a type from new issues and keeps it on old ones. UX gate only:
 * the Admin-only row rules are the authority (ADR-0016).
 */
const IssueTypesCard: React.FC<{ canManage: boolean; onDirtyChange: (dirty: boolean) => void }> = ({ canManage, onDirtyChange }) => {
  const { t } = useTranslation('administration');
  const query = useIncidentTypes();
  const mutations = useIncidentTypeMutations();
  return (
    <section id="issue-types" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="issue-types-heading">
      <div>
      <h2 id="issue-types-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.issueTypes.title', 'Issue types')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('admin.issueTypes.helper', 'The types people choose when they raise an issue, and the groups the closing-time report uses. Renaming a type renames it on every issue that has it. Archiving hides a type from new issues; issues that already have it keep it.')}</p>
      </div><div className="min-w-0 space-y-3">
        <SettingsListEditor query={query} mutations={mutations} kind="issue-types" canManage={canManage} onDirtyChange={onDirtyChange}
          addLabel={t('admin.issueTypes.addLabel', 'New issue type')}
          saved={t('admin.issueTypes.saved', 'Issue types saved')}
          duplicate={t('admin.issueTypes.duplicate', 'That type is already in the list')}
          loadError={t('admin.issueTypes.loadError', 'The issue types could not be loaded.')}
          notice={(count) => count <= 1 && (
              <p className="text-control text-foreground" data-testid="issue-types-near-empty">
                {count === 0
                  ? t('admin.issueTypes.empty', 'No issue types yet, so nobody can raise an issue. Add your organisation\'s types below.')
                  : t('admin.issueTypes.nearEmpty', 'Only one type is listed. Add your organisation\'s own types below so issues can be grouped and timed by type.')}
              </p>
          )} />
      </div>
    </section>
  );
};

const OrgIssueTypes: React.FC = () => {
  const may = usePermission();
  const canManage = may('manage', 'incidentTypes');
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((value: boolean) => setDirty(value), []);
  const wasAllowed = useRef(false);
  if (canManage) wasAllowed.current = true;
  if (!wasAllowed.current || (!canManage && !dirty)) return null;
  return <IssueTypesCard canManage={canManage} onDirtyChange={onDirtyChange} />;
};
export default OrgIssueTypes;
