import React from 'react';
import { Link } from 'react-router';
import { Trans, useTranslation } from 'react-i18next';
import { useFeature } from '@/src/auth/useFeature';
import { usePermission } from '@/src/auth/usePermission';

/** A search with no match in Projects may be a lead: say where leads are listed, to a person who may open that page. */
export const LeadsInPipelineHint: React.FC = () => {
  const { t } = useTranslation();
  const may = usePermission();
  const on = useFeature('sales_pipeline');
  // The same rule the Sales Pipeline page applies to itself (useSalesModel).
  if (!on || !may('transition', 'project')) return null;
  return <Trans t={t} i18nKey="projects:empty.leadsElsewhere" defaults="Leads and tenders are not in this list. Look for them in <1>Sales Pipeline</1>."
    components={{ 1: <Link to="/sales" className="text-primary-text underline underline-offset-2" /> }} />;
};
