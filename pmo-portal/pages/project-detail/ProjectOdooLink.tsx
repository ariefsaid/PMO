/**
 * AC-ODC-050/054, FR-ODC-070/112: a project's Odoo cost account. A project links to an account of the chosen plan (Odoo's
 * Project app is never involved); the Admin or the project's own manager links and unlinks. Reads PMO's mirror, so it works
 * while Odoo is down. The server decides who may link (`link_odoo_cost_account`); the controls here are only the UX.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Combobox, type ComboboxOption } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useOdooProjectLinks, useOdooSetup, useOdooConnection } from '@/src/hooks/useOdoo';
import { OdooConnectionBanner } from '@/src/components/integrations/odoo/OdooConnectionBanner';
import { odooErrorMessage } from '@/src/components/integrations/odoo/odooErrors';
import { usePagedPickerSearch } from '@/src/hooks/usePagedPickerSearch';
import { getProjectOdooAccountById, searchProjectOdooChoices, type ProjectOdooChoice } from '@/src/lib/repositories/projectOdooChoices';

const accountLabel = (account: ProjectOdooChoice) => [account.code, account.name].filter(Boolean).join(' ');

function OdooLinkChoice({ scope, taken, saving, onSave }: {
  scope: 'plans' | number;
  taken?: ReadonlySet<string>;
  saving: boolean;
  onSave: (id: string, onSuccess: () => void) => void;
}) {
  const { t } = useTranslation();
  const orgId = useAuth().currentUser?.org_id;
  const [selected, setSelected] = useState<ComboboxOption | null>(null);
  const isPlan = scope === 'plans';
  const isTaken = Boolean(selected && taken?.has(selected.value));
  useEffect(() => {
    if (isTaken) setSelected(null);
  }, [isTaken]);
  const { rows, ...search } = usePagedPickerSearch(
    ['odoo', 'project-link-choices', orgId, scope], Boolean(orgId),
    (query, offset) => searchProjectOdooChoices(scope, query, offset),
  );
  const options = rows.filter((row) => !taken?.has(row.id))
    .map((row) => ({ value: row.id, label: isPlan ? row.name : accountLabel(row) }));
  const noun = isPlan ? t('administration:odoo.projectLink.planNoun', 'analytic plan') : t('administration:odoo.projectLink.accountNoun', 'cost account');
  const moreLabel = isPlan ? t('administration:odoo.projectLink.morePlans', 'Show more analytic plans') : t('administration:odoo.projectLink.moreAccounts', 'Show more cost accounts');

  return (
    <div className="space-y-2">
      {isPlan && <p className="text-sm text-muted-foreground">{t('administration:odoo.projectLink.choosePlan', 'Choose the Odoo analytic plan whose accounts are your projects. This is done once.')}</p>}
      <Combobox searchSurface={isPlan ? 'odoo-analytic-plan-picker' : 'odoo-cost-account-picker'} module="administration"
        label={isPlan ? t('administration:odoo.projectLink.plan', 'Analytic plan') : t('administration:odoo.projectLink.account', 'Cost account')}
        noun={noun}
        placeholder={t('administration:odoo.mapOnce.choose', 'Choose…')}
        value={isTaken ? null : selected?.value ?? null}
        selectedOption={isTaken ? null : selected}
        onChange={(_id, option) => setSelected(option)}
        className="w-full"
        emptyMessage={search.hasMore ? '' : undefined}
        serverSearch={{ ...search, options, moreLabel }}
      />
      <Button size="sm" loading={saving} disabled={!selected || isTaken}
        onClick={() => { if (selected && !isTaken) onSave(selected.value, () => setSelected(null)); }}>
        {isPlan ? t('administration:odoo.projectLink.usePlan', 'Use this plan') : t('administration:odoo.projectLink.link', 'Link')}
      </Button>
    </div>
  );
}

export function ProjectOdooLink({ projectId, managerId }: { projectId: string; managerId: string | null }) {
  const { t } = useTranslation();
  const me = useAuth().currentUser;
  const { realRole, effectiveRole } = useEffectiveRole();
  const links = useOdooProjectLinks();
  const conn = useOdooConnection(true, { poll: false }).data;
  const link = useOdooSetup('link-project');
  const unlink = useOdooSetup('unlink-project');
  const setPlan = useOdooSetup('set-analytic-plan');
  const mine = links.data?.linked.find((row) => row.projectId === projectId);
  const inSnapshot = links.data?.accounts.find((account) => account.id === mine?.accountId);
  const accountById = useQuery({
    queryKey: ['odoo', 'project-link-account', me?.org_id, mine?.accountId],
    queryFn: () => getProjectOdooAccountById(mine!.accountId),
    enabled: Boolean(me?.org_id && mine && !inSnapshot),
  });
  const savedAccount = inSnapshot ?? accountById.data;
  const [error, setError] = useState<string | null>(null);

  // View-only while impersonating; otherwise the Admin, or the project's own manager.
  const mayLink = realRole === effectiveRole && (realRole === 'Admin' || (realRole === 'Project Manager' && Boolean(me?.id) && managerId === me?.id));
  const run = async (m: { mutateAsync: (i: Record<string, unknown>) => Promise<unknown> }, input: Record<string, unknown>, after?: () => void) => {
    setError(null);
    try { await m.mutateAsync(input); after?.(); } catch (err) { setError(odooErrorMessage(t, err)); }
  };

  const title = <h4 className="text-sm font-medium text-muted-foreground">{t('administration:odoo.projectLink.title', 'Odoo cost account')}</h4>;
  if (links.isPending) return <div>{title}<ListState variant="loading" rows={1} /></div>;
  if (links.isError || !links.data) {
    return <div>{title}<ListState variant="error" title={t('administration:odoo.projectLink.loadFailed', 'The Odoo link could not be loaded.')} onRetry={() => void links.refetch()} retryLabel={t('administration:odoo.projectLink.retry', 'Retry')} /></div>;
  }
  const { planId, linked } = links.data;
  const taken = new Set(linked.map((l) => l.accountId));
  const why: Record<string, string> = {
    archived: t('administration:odoo.projectLink.archived', 'The cost account was archived in Odoo.'),
    tombstoned: t('administration:odoo.projectLink.tombstoned', 'The cost account was deleted in Odoo.'),
    'moved-company': t('administration:odoo.projectLink.moved', 'The cost account moved to another Odoo company.'),
  };

  return (
    <div className="space-y-2" data-testid="project-odoo-link">
      {/* FR-ODC-033: this screen shows Odoo-derived accounts, so it carries the same connection banner as the directory. */}
      {conn && <OdooConnectionBanner connection={conn.connection} binding={{ status: conn.status, activated: conn.activated }} />}
      {title}
      {mine ? (
        <div className="space-y-1.5">
          <p className="break-words text-sm font-medium text-foreground">{savedAccount ? accountLabel(savedAccount) : mine.accountId}</p>
          {mine.attention && (
            <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
              <StatusPill variant="warn">{t('administration:odoo.mapOnce.attention', 'Needs attention')}</StatusPill>
              <span>{why[mine.attention] ?? t('administration:odoo.projectLink.attention', 'The cost account needs a look in Odoo.')}</span>
            </p>
          )}
          {mayLink && <Button size="sm" variant="outline" loading={unlink.isPending} onClick={() => void run(unlink, { projectId })}>{t('administration:odoo.projectLink.unlink', 'Unlink')}</Button>}
        </div>
      ) : planId === null ? (
        mayLink && realRole === 'Admin' ? (
          <OdooLinkChoice key="plans" scope="plans" saving={setPlan.isPending}
            onSave={(id) => void run(setPlan, { planId: id })} />
        ) : <p className="text-sm text-muted-foreground">{t('administration:odoo.projectLink.askAdmin', 'Not linked yet. Ask an administrator to choose the Odoo analytic plan first.')}</p>
      ) : mayLink ? (
        <OdooLinkChoice key={planId} scope={planId} taken={taken} saving={link.isPending}
          onSave={(id, after) => void run(link, { projectId, accountId: id }, after)} />
      ) : <p className="text-sm text-muted-foreground">{t('administration:odoo.projectLink.notLinked', 'Not linked to an Odoo cost account.')}</p>}
      {error && <p role="alert" className="text-sm text-destructive-text">{error}</p>}
    </div>
  );
}
