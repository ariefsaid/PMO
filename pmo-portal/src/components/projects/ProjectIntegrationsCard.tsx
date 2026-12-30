import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecordReference } from '@/src/components/blocks/RecordReference';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card } from '@/src/components/blocks/Card';
import { Icon } from '@/src/components/blocks/Icon';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useIntegrations } from '@/src/hooks/useIntegrations';
import { CanWrite, usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import type { LinkClickUpProjectInput, ProjectBinding } from '@/src/lib/repositories/types';
import { tierLabel } from '@/src/components/integrations/integrationLabels';
import { MemberMapNotice } from '@/src/components/integrations/MemberMapNotice';
import { memberMapUnavailable } from '@/src/components/integrations/memberMapUnavailable';
import { TaskListMatchReview } from '@/src/components/integrations/TaskListMatchReview';
import { proposeTaskListMatches } from '@/src/lib/repositories/taskListMatchReview';

/**
 * Project-level integration link/unlink control for ClickUp only.
 * Renders on the project detail page (Tasks tab or a dedicated Integrations section).
 * Gate: `can('edit','project')` for Link/Unlink controls (server re-enforces project-scoped PM check).
 * NOTE: `policy.ts` has NO project-scoped integration primitive; `can('edit','project')` is an
 * ORG-WIDE hint (DELIVERY roles) — the SERVER does the real project-scoped check
 * (ADR-0016: can() is UX-only).
 * DEFER(P4/owner): per-project ERPNext company link — ERPNext is org-level; revisit as an org-settings enhancement
 */
export const ProjectIntegrationsCard: React.FC<{ projectId: string; projectName?: string }> = ({
  projectId,
  projectName = '',
}) => {
  const { t } = useTranslation();
  const may = usePermission();
  const canEditProject = may('edit', 'project');
  const {
    clickupLists,
    isListsPending,
    isListsError,
    listsError,
    refetchLists,
    linkProject,
    unlinkProject,
    projectBindings,
    isBindingsPending,
    isBindingsError,
    bindingsError,
    refetchBindings,
    getBinding,
  } = useIntegrations({ loadCompanies: false });

  const clickupBinding = getBinding('clickup');

  // Find the binding for THIS project (ClickUp only)
  const projectClickUpBinding = projectBindings.find(
    (b) => b.external_tier === 'clickup' && b.project_id === projectId,
  );

  // Determine if ClickUp is connected at org level
  const clickupConnected = clickupBinding?.status === 'active';
  const cardClass = 'p-3';

  // UI state
  const [linkError, setLinkError] = useState<string | null>(null);
  // Failed-unlink detail lives on the card (the link modal is closed), separate from linkError.
  // #1223: `unconfirmed` marks the timeout family — the request ended without a usable answer, so
  // the card may not claim the link survived; it re-reads the bindings instead.
  const [unlinkFailure, setUnlinkFailure] = useState<{ detail: string; unconfirmed: boolean } | null>(null);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);
  const [isUnlinkConfirmOpen, setIsUnlinkConfirmOpen] = useState(false);

  const matchProposal = proposeTaskListMatches(
    [{ id: projectId, name: projectName }],
    clickupLists,
    projectBindings,
  )[0];
  const proposedListId = matchProposal?.state === 'proposed' ? matchProposal.listId : null;
  const linkedListIds = new Set(projectBindings
    .filter((binding) => binding.external_tier === 'clickup' && binding.disconnected_at === null)
    .map((binding) => binding.external_container_id));
  const availableClickUpLists = clickupLists.filter((list) => !linkedListIds.has(list.id));

  const handleLinkClick = () => {
    setLinkError(null);
    setIsLinkModalOpen(true);
  };

  const handleLinkConfirm = async (input: LinkClickUpProjectInput) => {
    try {
      await linkProject.mutateAsync(input);
      setLinkError(null);
      setIsLinkModalOpen(false);
      void refetchBindings();
    } catch (err) {
      const { detail } = classifyMutationError(err);
      setLinkError(detail);
    }
  };

  const handleUnlinkClick = () => {
    setIsUnlinkConfirmOpen(true);
  };

  const handleUnlinkConfirm = async () => {
    try {
      await unlinkProject.mutateAsync({ tier: 'clickup', projectId });
      setUnlinkFailure(null);
      setIsUnlinkConfirmOpen(false);
      refetchBindings();
    } catch (err) {
      // AC-ERR-002: the classification decides the wording — a REQUEST_TIMEOUT means we never heard
      // back, so the outcome is unknown. #1223: neutral copy for that family, and the bindings are
      // re-read so the card shows the state the server actually holds rather than the one it assumed.
      const { detail, classification } = classifyMutationError(err, undefined, {
        detailOverrides: {
          REQUEST_TIMEOUT: t('uxs21.unlinkTimeoutDetail', 'The request timed out before the server answered.'),
        },
      });
      setUnlinkFailure({ detail, unconfirmed: classification === 'timeout' });
      setIsUnlinkConfirmOpen(false);
      void refetchBindings();
    }
  };

  /**
   * SUB-F: a linked project is ONE line — "Linked to ClickUp list X · Unlink". The list name, the
   * link/read failures and a failed unlink stay (they are abnormal and actionable); the card
   * chrome, the "Linked" pill, the initial-source line and the "transfer not confirmed" paragraph
   * are gone.
   */
  const renderLinkStatus = (binding: ProjectBinding) => {
    const listId = binding.external_container_id;
    const list = clickupLists.find((l) => l.id === listId);
    const saved = isListsPending && !isListsError
      ? t('uxs21.listDetailsLoading', 'Loading list details…')
      : t('uxs21.listUnavailable', 'List unavailable. Its saved link is kept.');

    return (
      <div className="space-y-2" data-tier="clickup">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground">
          <Icon name="plug" className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>
            {list
              ? t('projectTabs:clickup.linkedTo', 'Linked to {{tier}} list {{name}}', { tier: tierLabel('clickup'), name: list.name })
              : t('projectTabs:clickup.linkedSaved', 'Linked to {{tier}}. {{detail}}', { tier: tierLabel('clickup'), detail: saved })}
          </span>
          {!list && <RecordReference ids={[listId]} />}
          <CanWrite entity="project" action="edit">
            <span aria-hidden="true" className="text-muted-foreground">·</span>
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive-text hover:bg-destructive/10 hover:text-destructive-text"
              aria-label={`Unlink from ${tierLabel('clickup')}`}
              onClick={handleUnlinkClick}
              disabled={unlinkProject.isPending}
            >
              {t('projectTabs:clickup.unlink', 'Unlink')}
            </Button>
          </CanWrite>
        </p>
        {memberMapUnavailable(binding) && <MemberMapNotice />}
        {isListsError && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{t('uxs21.listReadUnavailable', 'List details could not be refreshed. The saved list link is retained.')}</span>
            <Button variant="outline" size="sm" onClick={() => refetchLists()}>
              <Icon name="refresh" className="size-3.55" aria-hidden="true" />
              {t('uxs21.retryLists', 'Retry list details')}
            </Button>
          </div>
        )}
        {isBindingsError && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
            <span>{t('uxs21.bindingReadUnavailable', 'Project link details could not be refreshed. The saved link is retained.')}</span>
            <Button variant="outline" size="sm" onClick={() => refetchBindings()}>
              <Icon name="refresh" className="size-3.55" aria-hidden="true" />
              {t('uxs21.retryBinding', 'Retry project link')}
            </Button>
          </div>
        )}
        {unlinkFailure && (
          <div
            role="alert"
            className="flex max-w-[65ch] items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/[0.07] px-3 py-2 text-sm"
          >
            <Icon name="alert" className="mt-px size-4 shrink-0 text-destructive" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-medium text-destructive-text">
                {unlinkFailure.unconfirmed
                  ? t('uxs21.unlinkUnconfirmed', "We couldn't confirm the unlink. The link details are refreshing — check the current state before trying again.")
                  : t('uxs21.unlinkFailed', 'Could not unlink from ClickUp. The project is still linked. Use Unlink from ClickUp to try again.')}
              </p>
              <p className="mt-0.5 text-muted-foreground">{unlinkFailure.detail}</p>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderNotLinked = () => (
    <CanWrite entity="project" action="edit">
      <Button variant="outline" size="sm" onClick={handleLinkClick} disabled={isListsPending || linkProject.isPending}>
        <Icon name="plus" className="size-3.55" aria-hidden="true" />
        {t('administration:projectIntegrations.link', 'Link to {{tier}}', { tier: tierLabel('clickup') })}
      </Button>
    </CanWrite>
  );

  const renderClickUpCard = () => {
    // Error state for lists query — ONLY while the org binding is ACTIVE (issue #449). A
    // not-connected org renders the quiet "Not connected" card below instead: a late/stale
    // lists failure (the query is disabled when the binding is inactive, but react-query keeps
    // its last error state) must never hijack an unlinked project's card.
    if (isListsError && clickupConnected && !projectClickUpBinding) {
      // AC-449-3: human copy ONLY. Never render `listsError.message` — supabase-js transport
      // text ("Failed to send a request to the Edge Function…") is diagnostics, not product
      // copy. Raw detail goes to the DEV console, same rule as classifyMutationError (AC-ERR-002).
      if (import.meta.env.DEV) console.debug('[clickup-lists-error]', listsError);
      return (
        <Card key="clickup" className={cardClass} data-tier="clickup">
          <div className="flex items-center gap-2">
            <Icon name="plug" />
            <h3 className="text-[15px] text-foreground font-semibold">{tierLabel('clickup')}</h3>
            <StatusPill variant="neutral" className="bg-destructive/10 text-destructive-text">
              {t('administration:projectIntegrations.listsFailed', 'Lists could not be loaded.')}
            </StatusPill>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <p className="text-sm text-destructive-text">{t('administration:projectIntegrations.unreachable', "Couldn't reach ClickUp. Check the connection, then retry.")}</p>
            <Button variant="outline" size="sm" onClick={() => refetchLists()}>
              <Icon name="refresh" className="size-3.55" aria-hidden="true" />
              {t('ui.listState.retry', 'Retry')}
            </Button>
          </div>
        </Card>
      );
    }

    // Error state for project bindings query
    if (isBindingsError && !projectClickUpBinding) {
      // Human copy only, as for the lists error above.
      if (import.meta.env.DEV) console.debug('[clickup-bindings-error]', bindingsError);
      return (
        <Card key="clickup" className={cardClass} data-tier="clickup">
          <div className="flex items-center gap-2">
            <Icon name="plug" />
            <h3 className="text-[15px] text-foreground font-semibold">{tierLabel('clickup')}</h3>
            <StatusPill variant="neutral" className="bg-destructive/10 text-destructive-text">
              {t('administration:projectIntegrations.bindingsFailed', 'Failed to load')}
            </StatusPill>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <p className="text-sm text-destructive-text">{t('administration:projectIntegrations.bindingsFailedDetail', 'Project bindings could not be loaded. Check your connection, then retry.')}</p>
            <Button variant="outline" size="sm" onClick={() => refetchBindings()}>
              <Icon name="refresh" className="size-3.55" aria-hidden="true" />
              {t('ui.listState.retry', 'Retry')}
            </Button>
          </div>
        </Card>
      );
    }

    if (projectClickUpBinding) return renderLinkStatus(projectClickUpBinding);

    return (
      <Card key="clickup" className={cardClass} data-tier="clickup">
        <div className="flex items-center gap-2">
          <Icon name="plug" />
          <h3 className="text-[15px] text-foreground font-semibold">{tierLabel('clickup')}</h3>
          <StatusPill variant="neutral" className="bg-secondary">Connected (org)</StatusPill>
        </div>

        <div className="mt-3">{renderNotLinked()}</div>

        {isListsPending && <ListState variant="loading" rows={1} />}
      </Card>
    );
  };

  // SUB-F: nothing to show — and no skeleton for a card that may not exist — until ClickUp is
  // connected for the org or this project is linked. A failed bindings read still shows its alert.
  if (isBindingsPending) return null;
  if (!clickupConnected && !projectClickUpBinding && !isBindingsError) return null;

  return (
    <div className="mt-5 max-w-3xl" data-testid="project-integrations-compact">
      <div className="flex flex-col gap-3.5" data-testid="project-integrations-cards">
        {renderClickUpCard()}
      </div>

      {/* Link Modal */}
      {isLinkModalOpen && (
        <TaskListMatchReview
          open
          projectId={projectId}
          projectName={projectName}
          lists={availableClickUpLists}
          proposedListId={proposedListId}
          canConfirm={canEditProject}
          saving={linkProject.isPending}
          error={linkError}
          onClose={() => setIsLinkModalOpen(false)}
          onConfirm={handleLinkConfirm}
        />
      )}

      {/* Unlink ConfirmDialog */}
      <ConfirmDialog
        open={isUnlinkConfirmOpen}
        tone="destructive"
        title={t('administration:projectIntegrations.unlinkTitle', 'Unlink from {{tier}}?', { tier: tierLabel('clickup') })}
        description={t('administration:projectIntegrations.unlinkBody', 'Synced tasks are retained; syncing stops. You can relink later with the same or different settings.')}
        confirmLabel={t('administration:projectIntegrations.unlink', 'Unlink from {{tier}}', { tier: tierLabel('clickup') })}
        loading={unlinkProject.isPending}
        onConfirm={handleUnlinkConfirm}
        onCancel={() => setIsUnlinkConfirmOpen(false)}
      />
    </div>
  );
};
