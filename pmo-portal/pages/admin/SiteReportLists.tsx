import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import SettingsListEditor from './SettingsListEditor';
import { useSiteReportList, useSiteReportListMutations } from '@/src/hooks/useSiteReportLists';
import type { DsrListKind } from '@/src/lib/db/dailySiteReports';

/**
 * Administration › Projects › Site report lists (#2621, FR-DSR-003/004, migration 1040): the idle reasons and weather
 * conditions offered on a site report. An Admin adds, renames and archives/restores; everyone else reads nothing here.
 * Admin-only via `can('manage', 'siteReportLists')` (UX); the Admin-only row rules are the authority (ADR-0016).
 */
function ListEditor({ kind, title }: { kind: DsrListKind; title: string }) {
  const { t } = useTranslation('administration');
  const query = useSiteReportList(kind);
  const mutations = useSiteReportListMutations(kind);
  return <SettingsListEditor query={query} mutations={mutations} kind={kind} title={title}
    addLabel={t('admin.siteReportLists.addLabel', 'New {{list}} entry', { list: title.toLowerCase() })}
    saved={t('admin.siteReportLists.saved', 'List saved')}
    duplicate={t('admin.siteReportLists.duplicate', 'That name is already in the list')}
    loadError={t('admin.siteReportLists.loadError', "Couldn't load the list")} />;
}

const SiteReportLists: React.FC = () => {
  const { t } = useTranslation('administration');
  const may = usePermission();
  if (!may('manage', 'siteReportLists')) return null;
  return (
    <section id="site-report-lists" tabIndex={-1} className="grid scroll-mt-4 gap-3 md:grid-cols-[minmax(0,0.45fr)_minmax(0,0.55fr)] md:gap-6" aria-labelledby="site-report-lists-heading">
      <div>
      <h2 id="site-report-lists-heading" className="text-group font-semibold tracking-[-0.01em]">{t('admin.siteReportLists.title', 'Site report lists')}</h2>
      <p className="mt-1 max-w-prose text-control text-muted-foreground">{t('admin.siteReportLists.helper', 'The choices offered on a site report. Archiving hides a choice from new reports; reports that already use it keep it.')}</p>
      </div><div className="grid min-w-0 gap-6">
        <ListEditor kind="idle" title={t('admin.siteReportLists.idle', 'Idle reasons')} />
        <ListEditor kind="weather" title={t('admin.siteReportLists.weather', 'Weather conditions')} />
      </div>
    </section>
  );
};
export default SiteReportLists;
