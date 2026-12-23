import React, { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { DecisionContextSummary } from '@/src/components/blocks/DecisionContextSummary';
import { FigureContent, TaxBasisLabel } from '@/src/components/blocks/figures';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useToast } from '@/src/components/blocks/Toast';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { RecordHolderLine } from '@/src/components/templates/RecordHolderLine';
import { useProjectMutations } from '@/src/hooks/useProjects';
import { useProjectMoneyInScope } from '@/src/hooks/useProjectMoneyScope';
import { useRoleLabels } from '@/src/hooks/useRoleLabels';
import { formatCurrency, formatDateTime, formatDayYear, formatTableMoney, formatTileMoney } from '@/src/lib/format';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import { refusalLine, useRefusalText } from '@/src/lib/refusals';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { HeaderFact } from './HeaderFact';

/** The viewer's part in a waiting contract value, or null when nothing waits or the viewer may not see money. */
export type AwaitingViewer = 'author' | 'confirmer' | 'other' | null;

/**
 * #3708: a contract value a Project Manager entered on an already won project waits for Admin, Executive or Finance.
 * The database decides (`confirm_project_contract_value`, 3047); this only chooses what the screen offers.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the hook that decides whether the parts below show at all
export function useAwaitingViewer(project: ProjectWithRefs | null | undefined): AwaitingViewer {
  const { currentUser } = useAuth();
  const may = usePermission();
  const moneyInScope = useProjectMoneyInScope(project ?? { id: '' });
  if (!project?.contract_value_awaiting || !moneyInScope) return null;
  if (project.contract_value_set_by && project.contract_value_set_by === currentUser?.id) return 'author';
  return may('editContractValue', 'project', { record: { status: project.status } }) ? 'confirmer' : 'other';
}

export const AwaitingHolderLine: React.FC<{ viewer: AwaitingViewer; onHistory: () => void }> = ({ viewer, onHistory }) => {
  const { t } = useTranslation(['project', 'projects', 'boardDrag']);
  const { currentUser } = useAuth();
  const { realRole } = useEffectiveRole();
  const { label } = useRoleLabels();
  const next = t('project:valueAwaiting.next', 'confirming the contract value.');
  return viewer === 'confirmer' && currentUser?.full_name
    ? <RecordHolderLine holder={currentUser.full_name} role={realRole ? label(realRole) : undefined} next={next} onHistory={onHistory} />
    : <RecordHolderLine holder={t('project:valueAwaiting.holders', 'Admin, Executive or Finance')} next={next} onHistory={onHistory} />;
};

/** The header's facts while the value waits: the contract as it was recorded. The usual facts move to Project details. */
export const AwaitingFacts: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  const { t } = useTranslation(['project', 'projects', 'boardDrag']);
  return (
    <section data-testid="project-awaiting-facts" aria-label={t('project:projectDetail.facts.ariaLabel', 'Project facts')} className="grid w-full min-w-0 grid-cols-2 gap-x-4 gap-y-3 text-control sm:grid-cols-4">
      <HeaderFact stacked label={t('common:projectDetail.header.contractValue', 'Contract value')} caption={<>
        {t('project:valueAwaiting.label', 'Awaiting confirmation')}
        {project.tax_treatment === 'inclusive' && <TaxBasisLabel treatment={project.tax_treatment} showDetails={false} className="block text-xs text-muted-foreground" />}
      </>}>
        <span data-testid="contract-value-amount" className="tabular-nums">
          <FigureContent value={formatTileMoney(project.contract_value, project.currency) ?? '—'} exactValue={formatTableMoney(project.contract_value, project.currency) ?? undefined} />
        </span>
      </HeaderFact>
      <HeaderFact stacked label={t('boardDrag:win.contractRef', 'Customer contract ref')}>{project.customer_contract_ref ?? '—'}</HeaderFact>
      <HeaderFact stacked label={t('boardDrag:win.contractDate', 'Contract date')}>{project.contract_date ? formatDayYear(project.contract_date) : '—'}</HeaderFact>
      <HeaderFact stacked label={t('project:valueAwaiting.source', 'Source')}>{t('project:valueAwaiting.sourceWon', 'Already won, recorded {{date}}', { date: formatDayYear(new Date(project.created_at)) })}</HeaderFact>
    </section>
  );
};

export const AwaitingNotice: React.FC<{ project: ProjectWithRefs; viewer: AwaitingViewer }> = ({ project, viewer }) => {
  const { t } = useTranslation(['project', 'projects', 'boardDrag']);
  const when = project.contract_value_set_at ? formatDateTime(new Date(project.contract_value_set_at)) : '—';
  const name = project.value_author?.full_name ?? '—';
  const bold = { 1: <b className="font-medium" /> };
  return (
    <StatusNotice tone="warning" density="roomy" layout="row" role="status" data-testid="contract-value-awaiting">
      <Icon name="clock" className="mt-0.5 size-4 shrink-0" />
      <p className="min-w-0 text-control">
        {viewer === 'author' ? (
          <Trans t={t} i18nKey="project:valueAwaiting.author" values={{ when }} components={bold}
            defaults="<1>The contract value is awaiting confirmation.</1> You entered it on {{when}}. You cannot confirm it yourself and the value is locked for your role. Invoices and work orders that rely on this value wait until it is confirmed." />
        ) : viewer === 'confirmer' ? (
          <Trans t={t} i18nKey="project:valueAwaiting.reviewer" values={{ name, when }} components={bold}
            defaults="<1>{{name}} proposed the contract value</1> on {{when}}. Your confirmation is recorded in your name." />
        ) : (
          <Trans t={t} i18nKey="project:valueAwaiting.other" values={{ name, when }} components={bold}
            defaults="<1>The contract value is awaiting confirmation.</1> {{name}} entered it on {{when}}. Invoices and work orders that rely on this value wait until it is confirmed." />
        )}
      </p>
    </StatusNotice>
  );
};

/** The second person's one action, with the dialog that names the record, the amount and the person who proposed it. */
export const ConfirmContractValueAction: React.FC<{ project: ProjectWithRefs }> = ({ project }) => {
  const { t } = useTranslation(['project', 'projects', 'boardDrag']);
  const { toast } = useToast();
  const refusal = useRefusalText();
  const { confirmContractValue } = useProjectMutations();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = project.contract_value ?? 0;
  const name = project.value_author?.full_name ?? '—';
  const amount = formatCurrency(value, project.currency);
  const confirm = async () => {
    setError(null);
    try {
      await confirmContractValue.mutateAsync({ id: project.id, value });
      setOpen(false);
      toast(t('project:valueAwaiting.confirmed', 'Contract value confirmed'), amount, 'success');
    } catch (err) {
      setError(refusalLine(refusal(err)));
    }
  };
  return (
    <>
      <Button variant="primary" size="sm" className="touch-target w-full sm:w-auto" onClick={() => { setError(null); setOpen(true); }}>
        {t('project:valueAwaiting.confirm', 'Confirm contract value')}
      </Button>
      <ConfirmDialog
        open={open}
        title={t('project:valueAwaiting.dialogTitle', 'Confirm the contract value?')}
        description={<>
          {t('project:valueAwaiting.dialogBody', 'You are confirming the value {{name}} proposed. It is recorded in your name and cannot be undone.', { name })}
          <DecisionContextSummary
            identity={[project.pmo_project_number ?? project.code, projectDisplayName(project)].filter(Boolean).join(' · ')}
            amount={amount}
            consequence={t('project:valueAwaiting.dialogEffect', 'The value takes effect for the project after you confirm it.')}
          />
        </>}
        confirmLabel={t('project:valueAwaiting.dialogConfirm', 'Confirm value')}
        loading={confirmContractValue.isPending}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={() => setOpen(false)}
      />
    </>
  );
};
