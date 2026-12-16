import { LinkExistingRecordFolders } from '@/src/components/m365/LinkExistingRecordFolders';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { Card } from '@/src/components/blocks/Card';
import { FormGrid, useEntityForm, type SubmitError } from '@/src/components/blocks/form';
import { Combobox, SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { useAuth } from '@/src/auth/useAuth';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { browseDrives, browseSites, type GraphReadRequest, type GraphSite } from '@/src/lib/m365/graphClient';
import { useDocumentLinkPermissions } from '@/src/components/m365/DocumentLinkPermissions';
import { useMicrosoftDocuments, useSetDefaultLibrary } from '@/src/hooks/useMicrosoftDocuments';

/**
 * Org default document library (AC-M365DOC-055/056/060). A singleton, Admin-managed starting point for
 * the Microsoft picker; it is display data only — it never grants item access and says nothing about
 * anyone's connection. Choosing browses through the Admin's OWN connection (GET-only); clearing is a
 * plain database write and needs no connection at all. A failed read is shown as unavailable, never as
 * "None", and the setting is never changed by a member's Microsoft denial. Impersonation is view-only.
 */
export const M365DefaultLibraryCard: React.FC = () => {
  const { t } = useTranslation();
  const permissions = useDocumentLinkPermissions();
  const { connection, defaultLibrary, isPending, defaultPending, defaultError, refetch } = useMicrosoftDocuments({ deferConnectionUntilDefault: true });
  const setDefault = useSetDefaultLibrary();
  const [chooseOpen, setChooseOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearError, setClearError] = useState<SubmitError | null>(null);

  // Arriving by the "Choose the default document library" link: bring this card into view.
  useEffect(() => {
    if (window.location.hash === '#m365-default-library') document.getElementById('m365-default-library')?.scrollIntoView?.({ block: 'start' });
  }, []);

  const canManage = permissions.manageDefault() && setDefault !== null;
  const connected = connection?.connected === true && connection.status === 'active';
  const readFailed = defaultError != null;

  async function confirmClear() {
    if (!setDefault) return;
    setClearError(null);
    try {
      await setDefault.mutateAsync(null);
      setClearOpen(false);
    } catch (error) {
      setClearError({
        headline: t('m365Documents.defaultLibrary.clearFailed', 'Could not clear the default library.'),
        detail: classifyMutationError(error, undefined, { module: 'unknown', operation: 'update' }).detail,
      });
    }
  }

  return (
    <>
    <Card id="m365-default-library" className="mb-3.5 scroll-mt-4 p-4" data-testid="m365-default-library">
      <div className="flex items-center gap-2">
        <Icon name="folder" aria-hidden="true" />
        <h3 className="text-group font-semibold text-foreground">
          {t('m365Documents.defaultLibrary.heading', 'Default document library')}
        </h3>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('m365Documents.defaultLibrary.description', 'Opens first in the document picker. Microsoft permissions still apply.')}
      </p>

      <div className="mt-3 min-w-0">
        {defaultPending ? (
          <ListState variant="loading" rows={1} />
        ) : readFailed ? (
          <ListState
            variant="error"
            title={t('m365Documents.defaultLibrary.unavailable', 'The default library could not be read')}
            sub={t('m365Documents.defaultLibrary.unavailableSub', 'The current setting is unchanged. Try again.')}
            onRetry={() => void refetch()}
          />
        ) : defaultLibrary ? (
          <p className="break-words text-control text-foreground" data-testid="m365-default-library-current">
            <span className="text-muted-foreground">{t('m365Documents.defaultLibrary.current', 'Current default:')} </span>
            {`${defaultLibrary.site_name} / ${defaultLibrary.drive_name}`}
          </p>
        ) : (
          <p className="text-control text-muted-foreground">{t('m365Documents.defaultLibrary.none', 'No default library is set.')}</p>
        )}
      </div>

      {canManage && (
        <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" disabled={!connected} onClick={() => setChooseOpen(true)}>
            {t('m365Documents.defaultLibrary.choose', 'Choose default library')}
          </Button>
          {defaultLibrary && !readFailed && (
            <Button variant="ghost" size="sm" onClick={() => { setClearError(null); setClearOpen(true); }}>
              {t('m365Documents.defaultLibrary.clear', 'Clear default')}
            </Button>
          )}
        </div>
      )}
      {canManage && !connected && !isPending && (
        <p className="mt-2 text-control text-muted-foreground">
          {t('m365Documents.defaultLibrary.connectHint', 'Needs your Microsoft 365 connection.')}{' '}
          <Link to="/integrations" className="font-medium text-foreground underline underline-offset-2">
            {t('m365Documents.defaultLibrary.connectLink', 'Open My integrations')}
          </Link>
        </p>
      )}

      {chooseOpen && <ChooseLibraryModal onClose={() => setChooseOpen(false)} />}
      <ConfirmDialog
        open={clearOpen}
        tone="destructive"
        title={t('m365Documents.defaultLibrary.clearTitle', 'Clear the default library?')}
        description={
          <>
            {t('m365Documents.defaultLibrary.clearDescription', 'The document picker will start from the location chooser. Existing links are not changed.')}
            {clearError && (
              <span role="alert" className="mt-2 block rounded-md border border-destructive/30 bg-destructive/[0.07] p-2 text-control text-destructive-text">
                <strong className="block">{clearError.headline}</strong>
                {clearError.detail}
              </span>
            )}
          </>
        }
        confirmLabel={t('m365Documents.defaultLibrary.clear', 'Clear default')}
        loading={setDefault?.isPending ?? false}
        onConfirm={() => void confirmClear()}
        onCancel={() => { setClearOpen(false); setClearError(null); }}
      />
    </Card>
    {canManage && (
      <Card className="mb-3.5 p-4" data-testid="m365-link-existing-folders-card">
        <div className="flex items-center gap-2">
          <Icon name="folder" aria-hidden="true" />
          <h3 className="text-group font-semibold text-foreground">
            {t('m365Documents.linkFolders.heading', 'Link existing folders to records')}
          </h3>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('m365Documents.linkFolders.description', 'Links existing folders to projects and cases without one. Creates none.')}
        </p>
        <div className="mt-3">
          <LinkExistingRecordFolders defaultAvailable={Boolean(defaultLibrary)} readFailed={readFailed} />
        </div>
      </Card>
    )}
    </>
  );
};

function ChooseLibraryModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id ?? null;
  const userId = currentUser?.id ?? null;
  const setDefault = useSetDefaultLibrary();
  const form = useEntityForm<{ site: string; drive: string }>({ initialValues: { site: '', drive: '' }, requiredFields: ['site', 'drive'] });
  const [submitError, setSubmitError] = useState<SubmitError | null>(null);
  const [saving, setSaving] = useState(false);
  const [pickedSite, setPickedSite] = useState<GraphSite | null>(null);
  const [siteOpen, setSiteOpen] = useState(false);
  const [typedSite, setTypedSite] = useState('');
  const [siteSearch, setSiteSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSiteSearch(typedSite.trim()), 250);
    return () => clearTimeout(timer);
  }, [typedSite]);

  const sites = useInfiniteQuery({
    queryKey: ['m365-default-sites', orgId, userId, siteSearch],
    queryFn: ({ pageParam }) => (pageParam ? browseSites(undefined, pageParam) : siteSearch ? browseSites(siteSearch) : browseSites()),
    initialPageParam: null as GraphReadRequest | null,
    getNextPageParam: (last, pages) => {
      if (!last.next || pages.length >= 100) return undefined;
      const nextKey = JSON.stringify(last.next);
      for (let i = 0; i < pages.length - 1; i += 1) {
        if (JSON.stringify(pages[i]?.next) === nextKey) return undefined;
      }
      return last.next;
    },
    enabled: siteOpen,
    retry: false,
  });
  const siteRows = useMemo(() => {
    const seen = new Set<string>();
    return (sites.data?.pages.flatMap((p) => p.value) ?? []).filter((s) => !seen.has(s.id) && seen.add(s.id));
  }, [sites.data]);
  const siteOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of siteRows) counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
    return siteRows.map((s) => ({
      value: s.id,
      label: s.name,
      sub: (counts.get(s.name) ?? 0) > 1 ? s.web_url : undefined,
      wrapLabel: true,
    }));
  }, [siteRows]);
  const siteSettled = typedSite.trim() === siteSearch;
  const siteStatus: 'loading' | 'ready' | 'error' = sites.isError ? 'error' : sites.isPending || !siteSettled ? 'loading' : 'ready';
  const siteId = form.values.site;
  const drives = useQuery({
    queryKey: ['m365-default-drives', orgId, userId, siteId],
    queryFn: async () => (await browseDrives(siteId)).value,
    enabled: siteId !== '',
    retry: false,
  });

  const site = (pickedSite && pickedSite.id === siteId ? pickedSite : null) ?? siteRows.find((s) => s.id === siteId) ?? null;
  const drive = drives.data?.find((d) => d.id === form.values.drive) ?? null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!site || !drive || !setDefault || saving) return;
    setSaving(true); setSubmitError(null);
    try {
      await setDefault.mutateAsync({ site_id: site.id, site_name: site.name, drive_id: drive.id, drive_name: drive.name });
      onClose();
    } catch (error) {
      setSubmitError({
        headline: t('m365Documents.defaultLibrary.saveFailed', 'Could not save the default library.'),
        detail: classifyMutationError(error, undefined, { module: 'unknown', operation: 'update' }).detail,
      });
    } finally {
      setSaving(false);
    }
  }

  const loadError = sites.isError || drives.isError;
  return (
    <EntityFormModal
      open
      title={t('m365Documents.defaultLibrary.modalTitle', 'Choose default library')}
      submitLabel={t('m365Documents.defaultLibrary.save', 'Save default')}
      disabledReason={t('m365Documents.defaultLibrary.disabledReason', 'Choose a site and a library to save.')}
      onSubmit={(e) => void submit(e)}
      onClose={onClose}
      submitDisabled={!form.isComplete || !site || !drive}
      loading={saving}
      submitError={submitError}
    >
      <FormGrid>
        <Combobox
          label={t('m365Documents.defaultLibrary.site', 'Site')}
          required
          noun={t('m365Documents.defaultLibrary.site', 'Site').toLowerCase()}
          className="col-span-full"
          value={form.values.site || null}
          selectedOption={site ? { value: site.id, label: site.name } : null}
          onChange={(value) => {
            const chosen = siteRows.find((s) => s.id === value) ?? null;
            if (chosen) setPickedSite(chosen);
            form.setValues({ site: value, drive: '' });
          }}
          placeholder={t('m365Documents.defaultLibrary.pickSite', 'Select a site')}
          serverSearch={{
            options: siteOptions,
            status: siteStatus,
            onQueryChange: setTypedSite,
            onOpenChange: setSiteOpen,
            onRetry: () => void sites.refetch(),
            hasMore: Boolean(sites.hasNextPage),
            onLoadMore: () => { if (!sites.isFetchingNextPage) void sites.fetchNextPage(); },
            moreLabel: t('m365Documents.picker.loadMore', 'Load more'),
          }}
        />
        <SelectField
          label={t('m365Documents.defaultLibrary.library', 'Library')}
          required
          fullWidth
          value={form.values.drive}
          onChange={(value) => form.setValue('drive', value)}
          options={(drives.data ?? []).map((d) => ({ value: d.id, label: d.name }))}
          placeholder={drives.isFetching ? t('m365Documents.defaultLibrary.loading', 'Loading…') : t('m365Documents.defaultLibrary.pickLibrary', 'Select a library')}
          disabled={siteId === '' || drives.isFetching}
        />
      </FormGrid>
      {loadError && (
        <p role="status" className="mt-2 text-control text-destructive-text">
          {t('m365Documents.defaultLibrary.browseFailed', 'Microsoft locations could not be loaded. Close this dialog and try again.')}
        </p>
      )}
    </EntityFormModal>
  );
}
