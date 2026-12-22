import { useNamedListDrafts } from './useNamedListDrafts';
import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { AdminOnlyNotice } from '@/src/components/admin/AdminReadOnlyScope';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FieldError } from '@/src/components/blocks/form';
import { TextField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { ListState } from '@/src/components/blocks/ListState';
import { cn } from '@/src/lib/ui/cn';
import { usePaymentChannelList, usePaymentChannelMutations, usePaymentChannelsOn } from '@/src/hooks/usePaymentChannels';
import type { PaymentChannel } from '@/src/lib/repositories/paymentChannels';

/**
 * #2698 — Administration: the organisation's list of payment channels. Payment channels are on for everyone (#2746), start from a
 * starter list the Admin then edits, and are hidden with the Purchasing extras module. UX gate only: the RPCs are the authority.
 */
export default function OrgPaymentChannels() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const canManage = usePermission()('manage', 'orgAccounting');
  const { on, query: onQuery } = usePaymentChannelsOn();
  // Read beside the on/off read, not after it: a cold open pays one round trip, not two (#3243). Shown only while on.
  const list = usePaymentChannelList(true);
  const m = usePaymentChannelMutations();
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string; original: string } | null>(null);
  const [archiving, setArchiving] = useState<PaymentChannel | null>(null);
  const drafts = useNamedListDrafts({
    rows: list.data ?? [],
    ready: canManage && on && !list.isPending && !list.isError && !onQuery.isError,
    refreshing: onQuery.fetchStatus !== 'idle' || list.fetchStatus !== 'idle',
    editing: Boolean(newName || editing || archiving),
    latest: () => {
      const state = qc.getQueryState<PaymentChannel[]>(['payment-channels', 'list', orgId]);
      const enabled = qc.getQueryState<boolean>(['payment-channels', 'enabled', orgId]);
      return { ready: state?.status === 'success' && state.fetchStatus === 'idle' && !state.isInvalidated
        && enabled?.status === 'success' && enabled.fetchStatus === 'idle' && !enabled.isInvalidated && enabled.data === true, rows: state?.data ?? [] };
    },
    reset: () => { setNewName(''); setEditing(null); setArchiving(null); m.save.reset(); m.archive.reset(); },
    write: m.save.mutateAsync,
    archive: (id, archived) => m.archive.mutateAsync({ id, archived }),
  });
  const lastError = [m.save, m.archive].find((x) => x.isError);
  const error = !drafts.shared && lastError ? classifyMutationError(lastError.error) : null;

  return (
    <section aria-labelledby="payment-channels-heading">
      <h2 id="payment-channels-heading" tabIndex={-1} className="scroll-mt-4 text-group font-semibold">{t('procurement:paymentChannel.heading', 'Payment channels')}</h2>
      <div className="mt-3 max-w-md">
        <p className="mb-2 text-control text-muted-foreground">{t('procurement:paymentChannel.intro', 'Record how each purchase request will be paid. Edit the list of channels here.')}</p>
        {drafts.shared && drafts.dirty && (!canManage || !on || onQuery.isError || list.isError || list.isPending) && <p role="status">{t('administration:purchaseDraftHeld', 'Unsaved changes are held until this setting is available again, or you reset them.')}</p>}
        {onQuery.isPending && <ListState variant="loading" rows={2} />}
        {!canManage && <AdminOnlyNotice className="mt-2 text-control text-muted-foreground">{t('procurement:paymentChannel.onlyAdmin', 'Only an Admin can change this.')}</AdminOnlyNotice>}
        {on && (list.isError ? <ListState variant="error" title={t('procurement:paymentChannel.loadError', 'Payment channels could not be loaded.')} onRetry={() => void list.refetch()} />
          : list.isPending ? <ListState variant="loading" rows={4} />
          : (
            <fieldset disabled={drafts.saving} className="min-w-0">
              {list.data.length === 0 && <p className="mt-2 text-control text-muted-foreground">{t('procurement:paymentChannel.empty', 'No channels yet.')}</p>}
              <ul aria-label={t('procurement:paymentChannel.listLabel', 'Channels')} className="mt-2 divide-y divide-border">
                {list.data.map((c) => (
                  <li key={c.id} className="flex min-h-11 flex-wrap items-center gap-2 py-1.5">
                    {canManage && editing?.id === c.id ? (
                      <form className="flex w-full items-end gap-2" onSubmit={(e) => {
                        e.preventDefault();
                        if (drafts.shared) {
                          if (!editing.name.trim()) return;
                          drafts.stage(editing.name, { id: c.id, name: editing.original, archived: false });
                          setEditing(null);
                        } else m.save.mutate({ id: c.id, name: editing.name }, { onSuccess: () => setEditing(null) });
                      }}>
                        <TextField label={t('procurement:paymentChannel.nameLabel', 'Channel name')} value={editing.name} onChange={(v) => setEditing({ ...editing, name: v })} maxLength={60} fullWidth />
                        <Button type="submit" variant="outline" loading={m.save.isPending}>{drafts.shared ? t('administration:listChange.apply', 'Apply name') : t('procurement:paymentChannel.renameSave', 'Save name')}</Button>
                        <Button type="button" variant="ghost" onClick={() => setEditing(null)}>{t('procurement:paymentChannel.cancel', 'Cancel')}</Button>
                      </form>
                    ) : (
                      <>
                        <span className={cn('min-w-0 flex-1 truncate', c.archived && 'text-muted-foreground')}>{c.name}{c.archived && <span className="ml-2 text-support">{t('procurement:paymentChannel.archivedTag', 'Archived')}</span>}</span>
                        {canManage && !c.archived && <Button variant="outline" size="sm" disabled={drafts.staged(c.id) || Boolean(editing)} aria-label={`${t('procurement:paymentChannel.rename', 'Rename')} ${c.name}`} onClick={() => setEditing({ id: c.id, name: c.name, original: c.name })}>{t('procurement:paymentChannel.rename', 'Rename')}</Button>}
                        {canManage && (c.archived
                          ? <Button variant="outline" size="sm" disabled={drafts.staged(c.id) || Boolean(editing)} aria-label={`${t('procurement:paymentChannel.restore', 'Restore')} ${c.name}`} onClick={() => drafts.shared ? drafts.stage(c.name, c, false) : m.archive.mutate({ id: c.id, archived: false })}>{t('procurement:paymentChannel.restore', 'Restore')}</Button>
                          : <Button variant="outline" size="sm" disabled={drafts.staged(c.id) || Boolean(editing)} aria-label={`${t('procurement:paymentChannel.archive', 'Archive')} ${c.name}`} onClick={() => setArchiving(c)}>{t('procurement:paymentChannel.archive', 'Archive')}</Button>)}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {canManage && (
                <form className="mt-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (drafts.shared) { drafts.stage(newName); setNewName(''); return; } m.save.mutate({ id: null, name: newName }, { onSuccess: () => setNewName('') }); }}>
                  <TextField label={t('procurement:paymentChannel.nameLabel', 'Channel name')} value={newName} onChange={setNewName} maxLength={60} fullWidth />
                  <Button type="submit" variant="outline" loading={m.save.isPending} disabled={!newName.trim()}>{t('procurement:paymentChannel.add', 'Add channel')}</Button>
                </form>
              )}
              {canManage && drafts.changes}
            </fieldset>
          ))}
        {error && <FieldError>{error.detail || error.headline}</FieldError>}
      </div>
      <ConfirmDialog
        open={canManage && on && archiving !== null}
        title={t('procurement:paymentChannel.archiveTitle', 'Archive channel')}
        description={t('procurement:paymentChannel.archiveDescription', 'Requests that already use this channel keep it. It can no longer be chosen for new ones.')}
        confirmLabel={t('procurement:paymentChannel.archiveConfirm', 'Archive channel')}
        loading={m.archive.isPending}
        onConfirm={() => { if (archiving && drafts.shared) { drafts.stage(archiving.name, archiving, true); setArchiving(null); } else if (archiving) m.archive.mutate({ id: archiving.id, archived: true }, { onSettled: () => setArchiving(null) }); }}
        onCancel={() => setArchiving(null)}
      />
    </section>
  );
}
