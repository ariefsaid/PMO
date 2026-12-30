import React, { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import ProjectFormModal from '../components/ProjectFormModal';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { useToast } from '@/src/components/blocks/Toast';
import { usePermission } from '@/src/auth/usePermission';
import { useFeature } from '@/src/auth/useFeature';
import { useProjectMutations } from '@/src/hooks/useProjects';
import { useListReturn } from '@/src/hooks/useListReturn';
import { readListReturnContext } from '@/src/lib/listReturnContext';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { refusalLine, useRefusalText } from '@/src/lib/refusals';
import { classifyMutationError, joinSentences } from '@/src/lib/classifyMutationError';

/**
 * One-step project create (#806): the whole header is editable on a page that looks like the
 * detail page. Nothing is written until Save; Save replaces this entry with the saved record
 * (keeping the list-return state, so Back returns to the originating list view).
 */
const ProjectNew: React.FC = () => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const may = usePermission();
  const navigate = useNavigate();
  const location = useLocation();
  const { create } = useProjectMutations();
  const refusalText = useRefusalText();
  const { returnToList } = useListReturn({ list: 'projects' });
  // Opened from Sales Pipeline, the form goes back there; from anywhere else, to Projects.
  const fromSales = Boolean(readListReturnContext(location.state, 'sales'));
  const leadsInPipeline = useFeature('sales_pipeline');
  const [dirty, setDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const holdLeave = useCallback((leave: () => void) => setPendingLeave(() => leave), []);
  const guardLeave = useUnsavedChangesGuard({ dirty, guardHistory: true, onBlocked: holdLeave });

  if (!may('create', 'project')) {
    return (
      <AccessDenied
        title={t('projects:create.accessDenied', "You can't create projects")}
        backLabel={t('projectDetail.backToProjects', 'Projects')}
        onBack={() => returnToList()}
      />
    );
  }

  return (
    <>
      <ProjectFormModal
        variant="page"
        backLabel={fromSales ? t('shell.nav.sales', 'Sales Pipeline') : t('projectDetail.backToProjects', 'Projects')}
        leadsInPipeline={leadsInPipeline}
        onDirtyChange={setDirty}
        onClose={() => guardLeave(() => (fromSales ? returnToList('sales') : returnToList()))}
        onSubmit={async (input) => {
          const row = await create.mutateAsync(input);
          toast(
            t('projects.toast.created', 'Project created'),
            row.contract_value_awaiting
              ? t('projects:create.valueAwaiting', '{{name}} is saved. The contract value is awaiting confirmation.', { name: input.name })
              : row.erpSetup === 'pending'
              ? t('projectDetail.erpLink.createdPending', '{{name}} saved. ERP linking needs attention; retry from the project page.', { name: input.name })
              : row.erpSetup === 'syncing'
                ? t('projects:erpLink.createdSyncing', '{{name}} saved. ERP linking is running in the background; the PMO project is ready to use.', { name: input.name })
                : leadsInPipeline && input.status === 'Leads'
                  ? t('projects:create.leadListed', '{{name}} is listed in Sales Pipeline until it is won.', { name: input.name })
                  : input.name,
            row.erpSetup === 'pending' || row.contract_value_awaiting ? 'warning' : 'success',
          );
          navigate(`/projects/${row.id}`, { replace: true, state: location.state });
        }}
        onError={(err) => {
          // FR-PLN-011 / AC-PLN-010: the plan's active-project cap (migration 0535, typed PL002)
          // refuses the create. Localised copy — never the DB's English sentence on screen.
          // The reason stays on the form, beside the entries it is about (#3708), and not in a toast that leaves.
          const refusal = refusalText(err);
          if (refusal.known) return refusalLine(refusal);
          const { headline, detail } = classifyMutationError(err, {
            PL002: t('projects:create.limitReached', "You've reached your plan's active-project limit"),
          }, {
            module: 'projects',
            operation: 'create',
            detailOverrides: {
              PL002: t(
                'projects:create.limitReachedDetail',
                'Nothing was created. Archive a project you no longer need, or ask your Operator to upgrade the plan.',
              ),
            },
          });
          return joinSentences(headline, detail);
        }}
      />
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => {
          const leave = pendingLeave;
          setPendingLeave(null);
          leave?.();
        }}
        onKeepEditing={() => setPendingLeave(null)}
      />
    </>
  );
};

export default ProjectNew;
