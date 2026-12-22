import { FramedListItem } from '@/src/components/blocks/FramedList';
import React, { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { FormBar, FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { ListPage } from '@/src/components/templates/ListPage';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid } from '@/src/components/blocks/form';
import { Combobox, TextField } from '@/src/components/blocks/fields';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { FileInput } from '@/src/components/blocks/FileInput';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useMyStockLocations, useStockWarehouses } from '@/src/hooks/useStock';
import { useProjectWorkOrdersForStock, useReturnable, useWoTransferRefresh } from '@/src/hooks/useStockWorkOrderTransfer';
import { useTransferSettings } from '@/src/hooks/useStockTransfers';
import { useQueueBack } from '@/src/hooks/useRowReturn';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { formatQuantity, isPositiveDecimal, normalizeDecimal } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { stockWorkOrderTransferRepository } from '@/src/lib/repositories/stockWorkOrderTransfer';

interface LineState { key: number; itemId: string; quantity: string }
const PROJECT_KINDS = new Set(['site', 'yard', 'staging']);
const itemOption = (r?: { itemId: string; itemCode: string; itemName: string; unitCode: string }) => (r ? { value: r.itemId, label: `${r.itemCode} - ${r.itemName}`, sub: r.unitCode, wrapLabel: true } : null);
const woLabel = (w: { wo_number?: string | null; title?: string | null; id: string }): string => [w.wo_number, w.title].filter(Boolean).join(' - ') || w.id;

/** Move leftover from one work order to another: a return from the first and an issue to the second, one document (#2691). Off until an Admin turns it on. */
const StockWorkOrderTransfer: React.FC = () => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const cancelMove = useQueueBack(() => navigate('/stock/documents'));
  const { toast } = useToast();
  const errorText = useStockErrorText();
  const refresh = useWoTransferRefresh();
  const enabled = useOrgSwitch('stockWoTransfers').data === true;
  const settings = useTransferSettings();
  const orgId = useAuth().currentUser?.org_id ?? '';
  const { realRole, effectiveRole } = useEffectiveRole();
  const [pickedProject, setPickedProject] = useState<ProjectChoice | null>(null);
  const warehouses = useStockWarehouses(false);
  const requestId = useRef(crypto.randomUUID());
  const nextKey = useRef(2);
  const [projectId, setProjectId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [paper, setPaper] = useState<File | null>(null);
  const [lines, setLines] = useState<LineState[]>([{ key: 1, itemId: '', quantity: '' }]);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const workOrders = useProjectWorkOrdersForStock(projectId || undefined);
  const returnable = useReturnable(from || undefined);
  const loc = getNumberLocale();
  const isAdmin = realRole === 'Admin';
  const mine = useMyStockLocations(true, { skipAdmin: true });
  const wos = useMemo(() => (workOrders.data ?? []).filter((w) => w.status !== 'Cancelled'), [workOrders.data]);
  const places = useMemo(
    () => (warehouses.data ?? []).filter((w) => PROJECT_KINDS.has(w.kind) && (w as { project_id?: string | null }).project_id === projectId && (isAdmin || mine.keeps(w.id))),
    [warehouses.data, projectId, isAdmin, mine],
  );
  const woOption = (w: { id: string; wo_number?: string | null; title?: string | null }) => ({ value: w.id, label: woLabel(w), wrapLabel: true });
  const held = useMemo(() => new Map((returnable.data ?? []).map((r) => [r.itemId, r])), [returnable.data]);
  const setLine = (key: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const toName = wos.find((w) => w.id === to);
  // #3141: the issue half is the one that needs the paper when the organisation extends handover proof to issues.
  const offersPaper = settings.data?.handoverScope === 'transfers_and_issues';
  const paperRequired = offersPaper && settings.data?.proofTiming !== 'may_follow';

  const barReason = settings.isPending ? t('form.bar.loadDetails')
    : settings.isError ? t('form.bar.retryDetails')
      : !projectId ? t('form.bar.pickProject')
      : !from ? t('form.bar.pickSourceWorkOrder')
        : !to ? t('form.bar.pickDestinationWorkOrder')
          : !location ? t('form.bar.pickLocation')
            : paperRequired && !paper ? t('form.bar.addPaper')
              : lines.map((line) => !line.itemId ? t('form.receiveBar.pickItem')
                : !line.quantity.trim() ? t('form.receiveBar.enterQuantity') : undefined).find(Boolean);
  const frame = (body: React.ReactNode, plain = false) => <ListPage hideHeader={plain} forceFrame={!plain} bodyClassName={plain ? undefined : 'p-3'} sectionNavigation={<StockTabs />}
    title={t('workOrderTransfer.title')} help={<p>{t('workOrderTransfer.intro')}</p>}>{body}</ListPage>;
  if (!enabled) return frame(<ListState variant="empty" icon="folder" title={t('workOrderTransfer.off.title')} sub={t('workOrderTransfer.off.sub')} />);
  if (realRole !== effectiveRole) return frame(<><ListState variant="empty" icon="folder" title={t('transfers.viewOnly')} /><FormBar submitLabel={t('workOrderTransfer.move')} cancelLabel={t('actions.cancel')} onCancel={cancelMove} onSubmit={() => {}} disabled reason={t('transfers.viewOnly')} /></>);

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!projectId) next.project = t('workOrderTransfer.errors.project');
    if (!from) next.from = t('workOrderTransfer.errors.from');
    if (!to) next.to = t('workOrderTransfer.errors.to');
    if (from && to && from === to) next.to = t('workOrderTransfer.errors.same');
    if (!location) next.location = t('workOrderTransfer.errors.location');
    if (paperRequired && !paper) next.paper = t('workOrderTransfer.errors.paper');
    const seen = new Set<string>();
    for (const l of lines) {
      if (!l.itemId) next[`item${l.key}`] = t('form.errors.item');
      else if (seen.has(l.itemId)) next[`item${l.key}`] = t('workOrderTransfer.errors.duplicate');
      seen.add(l.itemId);
      const q = normalizeDecimal(l.quantity);
      if (!isPositiveDecimal(q)) next[`qty${l.key}`] = t('form.errors.quantity');
      else if (l.itemId && held.has(l.itemId) && Number(q) > Number(held.get(l.itemId)!.quantity)) {
        next[`qty${l.key}`] = t('workOrderTransfer.errors.exceeds', { qty: formatQuantity(held.get(l.itemId)!.quantity, loc) });
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    setBusy(true); setError('');
    const input = {
      warehouseId: location, fromWorkOrderId: from, toWorkOrderId: to, note, disciplineId: null,
      lines: lines.map((l) => ({ itemId: l.itemId, quantity: normalizeDecimal(l.quantity), boqItemId: held.get(l.itemId)?.boqItemId ?? null })),
    };
    try {
      const id = paper
        ? await stockWorkOrderTransferRepository.postWithProof(input, requestId.current, orgId, paper)
        : await stockWorkOrderTransferRepository.post(input, requestId.current);
      await refresh();
      toast(t('workOrderTransfer.postedToast'), '', 'success');
      navigate(`/stock/work-order-transfer/${id}`);
    } catch (err) { setError(errorText(err)); setConfirm(false); } finally { setBusy(false); }
  };

  return frame(
    <>
      <form className="max-w-3xl" onSubmit={(e) => { e.preventDefault(); if (!barReason && validate()) setConfirm(true); }} noValidate>
      <div className="rounded-card border border-border bg-surface-canvas"><div className="space-y-6 p-4 sm:p-6">
      <FormCardTitle>{t('workOrderTransfer.title')}</FormCardTitle>
      <p className="text-control text-muted-foreground">{t('workOrderTransfer.intro')}</p>
        <FormErrorStrip>{error || undefined}</FormErrorStrip>
        {settings.isError && <Button type="button" variant="outline" onClick={() => void settings.refetch()}>{t('actions.retry')}</Button>}
        <FormGrid>
          <ProjectSearchField label={t('workOrderTransfer.project')} required statuses={['Ongoing Project']} value={projectId} selected={pickedProject}
            onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); setFrom(''); setTo(''); setLocation(''); setLines([{ key: nextKey.current++, itemId: '', quantity: '' }]); }}
            noneLabel={t('workOrderTransfer.projectPlaceholder')} error={errors.project} />
          <Combobox searchSurface="work-order-picker" module="stock" label={t('workOrderTransfer.from')} required value={from || null} selectedOption={wos.filter((w) => w.id === from).map(woOption)[0] ?? null}
            onChange={(v) => { setFrom(v); if (v === to) setTo(''); setLines([{ key: nextKey.current++, itemId: '', quantity: '' }]); }}
            loadOptions={() => Promise.resolve(wos.map(woOption))} placeholder={t('workOrderTransfer.woPlaceholder')} noun="work order" error={errors.from} />
          <Combobox searchSurface="work-order-picker" module="stock" label={t('workOrderTransfer.to')} required value={to || null} selectedOption={wos.filter((w) => w.id === to).map(woOption)[0] ?? null}
            onChange={setTo} loadOptions={() => Promise.resolve(wos.filter((w) => w.id !== from).map(woOption))} placeholder={t('workOrderTransfer.woPlaceholder')} noun="work order" error={errors.to} />
          <WarehouseField label={t('workOrderTransfer.location')} required value={location} onChange={setLocation} helper={t('workOrderTransfer.locationHelp')}
            warehouses={places} placeholder={t('form.warehousePlaceholder')} error={errors.location} />
        </FormGrid>
        {from && returnable.data && returnable.data.length === 0 && <p role="status" className="text-sm">{t('workOrderTransfer.nothingHeld')}</p>}
        <ul className="space-y-3">{lines.map((l, i) => {
          const h = l.itemId ? held.get(l.itemId) : undefined;
          return (
            <FramedListItem inset key={l.key} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-end">
              <Combobox searchSurface="stock-item-picker" module="stock" label={`${t('form.item')} ${i + 1}`} required value={l.itemId || null}
                selectedOption={itemOption(held.get(l.itemId)) ?? (l.itemId && returnable.data ? { value: l.itemId, label: t('workOrderTransfer.itemGone'), wrapLabel: true } : null)} onChange={(v) => setLine(l.key, { itemId: v })}
                loadOptions={() => Promise.resolve((returnable.data ?? []).flatMap((r) => itemOption(r) ?? []))}
                placeholder={t('workOrderTransfer.itemPlaceholder')} noun="item"
                helper={h ? t('workOrderTransfer.available', { qty: formatQuantity(h.quantity, loc), unit: h.unitCode }) : undefined} error={errors[`item${l.key}`]} />
              <TextField label={`${t('form.quantity')} ${i + 1}`} required inputMode="decimal" value={l.quantity} onChange={(v) => setLine(l.key, { quantity: v })} error={errors[`qty${l.key}`]} />
              {lines.length > 1 && <Button variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>{t('form.removeLine')}</Button>}
            </FramedListItem>);
        })}</ul>
        <Button variant="outline" onClick={() => setLines((ls) => [...ls, { key: nextKey.current++, itemId: '', quantity: '' }])}>{t('form.addLine')}</Button>
        <TextField label={t('form.note')} value={note} onChange={setNote} />
        {offersPaper && (
          <div className="space-y-1.5">
            <label htmlFor="wo-transfer-paper" className="block text-sm font-medium text-foreground">{t('workOrderTransfer.paper')}</label>
            <FileInput id="wo-transfer-paper" accept="application/pdf,image/png,image/jpeg,image/webp"
              aria-describedby="wo-transfer-paper-help"
              onChange={(e) => { setPaper(e.currentTarget.files?.[0] ?? null); setErrors((x) => ({ ...x, paper: '' })); }} />
            <p id="wo-transfer-paper-help" className="text-control text-muted-foreground">{paperRequired ? t('workOrderTransfer.paperRequired') : t('workOrderTransfer.paperOptional')}</p>
            {errors.paper && <p role="alert" className="text-control text-destructive">{errors.paper}</p>}
          </div>
        )}
      </div>
        <FormBar placement="card" submitLabel={t('workOrderTransfer.move')} cancelLabel={t('actions.cancel')} onCancel={cancelMove} loading={busy} disabled={Boolean(barReason)} reason={barReason} />
      </div>
      </form>
      <ConfirmDialog
        open={confirm}
        title={t('workOrderTransfer.confirm.title', { to: toName ? woLabel(toName) : '' })}
        description={t('workOrderTransfer.confirm.description')}
        confirmLabel={t('workOrderTransfer.move')}
        loading={busy}
        onConfirm={() => void submit()}
        onCancel={() => { if (!busy) setConfirm(false); }}
      />
    </>
  , true);
};
export default StockWorkOrderTransfer;
