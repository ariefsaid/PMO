import { FramedListItem } from '@/src/components/blocks/FramedList';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { stockUnitCode } from '@/src/lib/i18n/stockUnitLabel';
import { FormBar, FormCardTitle } from '@/src/components/blocks/form/FormBar';
import { ListPage } from '@/src/components/templates/ListPage';
import { StockTabs } from '@/src/components/stock/StockTabs';
import { ConfirmDialog } from '@/src/components/blocks/dialogs';
import { FormGrid } from '@/src/components/blocks/form';
import { Combobox, TextField } from '@/src/components/blocks/fields';
import { ProjectSearchField, type ProjectChoice } from '@/src/components/projects/ProjectSearchField';
import { WarehouseField } from '@/src/components/stock/WarehouseField';
import { WorkItemSelect } from '@/src/components/stock/WorkItemSelect';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { focusFirstInvalid } from '@/src/components/blocks/form/focusFirstInvalid';
import { parseRefusal } from '@/src/lib/refusals';
import { Button } from '@/src/components/blocks/ActionButton';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { ReadState } from '@/src/components/blocks/ReadState';
import { FileInput } from '@/src/components/blocks/FileInput';
import { FormErrorStrip } from '@/src/components/blocks/form';
import { useStockErrorText } from '@/src/components/stock/useStockErrorText';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAuth } from '@/src/auth/useAuth';
import { useIssuableWorkItems, useMyStockLocations, useStockWarehouses } from '@/src/hooks/useStock';
import { useProjectWorkOrdersForStock, useReturnable, useWoTransferRefresh } from '@/src/hooks/useStockWorkOrderTransfer';
import { useTransferSettings } from '@/src/hooks/useStockTransfers';
import { useQueueBack } from '@/src/hooks/useRowReturn';
import { useOrgSwitch } from '@/src/hooks/useOrgSwitch';
import { formatQuantity, isPositiveDecimal, readQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { stockWorkOrderTransferRepository } from '@/src/lib/repositories/stockWorkOrderTransfer';

interface LineState { key: number; itemId: string; quantity: string; boqItemId: string }
const blankLine = (key: number): LineState => ({ key, itemId: '', quantity: '', boqItemId: '' });
const PROJECT_KINDS = new Set(['site', 'yard', 'staging']);
const itemOption = (r: { itemId: string; itemCode: string; itemName: string }, sub?: string) => ({ value: r.itemId, label: `${r.itemName} · ${r.itemCode}`, sub, wrapLabel: true });
const woLabel = (w: { wo_number?: string | null; title?: string | null; id: string }): string => [w.wo_number, w.title].filter(Boolean).join(' · ') || w.id;

/** Move leftover from one work order to another: a return from the first and an issue to the second, one document (#2691). Off until an Admin turns it on. */
const StockWorkOrderTransfer: React.FC = () => {
  const { t } = useTranslation('stock');
  const navigate = useNavigate();
  const cancelMove = useQueueBack(() => navigate('/stock/documents'));
  const { toast } = useToast();
  const errorText = useStockErrorText();
  const refresh = useWoTransferRefresh();
  const enabled = useOrgSwitch('stockWoTransfers');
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
  const [lines, setLines] = useState<LineState[]>([blankLine(1)]);
  const [error, setError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** A move the server refused over one line's work item: the strip names the line and its field takes the focus (#3860). */
  const [refused, setRefused] = useState<{ key: number; missing: boolean } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const workOrders = useProjectWorkOrdersForStock(projectId || undefined);
  const returnable = useReturnable(from || undefined);
  // Read only while a line asks for a work item; its picker shares this read.
  const workItems = useIssuableWorkItems(returnable.data?.some((r) => !r.boqItemId && lines.some((l) => l.itemId === r.itemId)) ? projectId : undefined);
  const loc = getNumberLocale();
  const isAdmin = realRole === 'Admin';
  const mine = useMyStockLocations(true, { skipAdmin: true });
  // Only an issued work order has a number and still takes material; the list says how many others it leaves out.
  const wos = useMemo(() => (workOrders.data ?? []).filter((w) => w.status === 'Issued'), [workOrders.data]);
  const leftOut = (['Draft', 'Closed', 'Cancelled'] as const)
    .map((status) => ({ status, count: (workOrders.data ?? []).filter((w) => w.status === status).length }))
    .filter((x) => x.count > 0).map((x) => t(`workOrderTransfer.leftOut.${x.status}`, { count: x.count })).join(', ');
  const woListNote = leftOut ? t('workOrderTransfer.leftOut.line', { list: leftOut }) : undefined;
  const noWorkOrders = (query: string) => (query || !workOrders.data || wos.length > 0 ? undefined : t('workOrderTransfer.noneIssued'));
  const places = useMemo(
    () => (warehouses.data ?? []).filter((w) => PROJECT_KINDS.has(w.kind) && (w as { project_id?: string | null }).project_id === projectId && (isAdmin || mine.keeps(w.id))),
    [warehouses.data, projectId, isAdmin, mine],
  );
  const woOption = (w: { id: string; wo_number?: string | null; title?: string | null }) => ({ value: w.id, label: woLabel(w), wrapLabel: true });
  const held = useMemo(() => new Map((returnable.data ?? []).map((r) => [r.itemId, r])), [returnable.data]);
  const clearRefusal = (key: number) => { setErrors((e) => ({ ...e, [`boq${key}`]: '' })); setRefused((r) => (r?.key === key ? null : r)); };
  const setLine = (key: number, patch: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  /** The read names no single work item for what this line holds, so the person says which one moves. The server decides if it is valid. */
  const asksWorkItem = (l: LineState) => Boolean(l.itemId) && held.has(l.itemId) && !held.get(l.itemId)!.boqItemId;
  const holdsNothing = Boolean(from) && returnable.data?.length === 0;
  const fromWo = wos.find((w) => w.id === from);
  const toName = wos.find((w) => w.id === to);
  const refusedAt = refused ? lines.findIndex((l) => l.key === refused.key) : -1;
  const refusedItem = refusedAt >= 0 ? held.get(lines[refusedAt].itemId)?.itemName ?? '' : '';
  const projectName = pickedProject?.name ?? '';
  // Memoised: the strip takes the focus whenever its content changes, and typing must not call it back.
  const refusedText = useMemo(() => (refused && refusedAt >= 0
    ? <><strong className="font-semibold">{t('workOrderTransfer.refused.title')}</strong>{' '}
        {refused.missing ? t('workOrderTransfer.refused.missing', { n: refusedAt + 1, item: refusedItem }) : t('workOrderTransfer.refused.outside', { project: projectName })}</>
    : undefined), [refused, refusedAt, refusedItem, projectName, t]);
  useEffect(() => { if (refused) focusFirstInvalid(); }, [refused]);
  // #3141: the issue half is the one that needs the paper when the organisation extends handover proof to issues.
  const offersPaper = settings.data?.handoverScope === 'transfers_and_issues';
  const paperRequired = offersPaper && settings.data?.proofTiming !== 'may_follow';

  const barReason = settings.isPending ? t('form.bar.loadDetails')
    : settings.isError ? t('form.bar.retryDetails')
      : !projectId ? t('form.bar.pickProject')
      : !from ? t('form.bar.pickSourceWorkOrder')
        : holdsNothing ? t('workOrderTransfer.nothingToMove')
        : !to ? t('form.bar.pickDestinationWorkOrder')
          : !location ? t('form.bar.pickLocation')
            : paperRequired && !paper ? t('form.bar.addPaper')
              : lines.map((line) => !line.itemId ? t('form.receiveBar.pickItem')
                : asksWorkItem(line) && !line.boqItemId && !errors[`boq${line.key}`] ? t('form.bar.pickWorkItem')
                : !line.quantity.trim() ? t('form.receiveBar.enterQuantity') : undefined).find(Boolean);
  const frame = (body: React.ReactNode, plain = false) => <ListPage hideHeader={plain} forceFrame={!plain} bodyClassName={plain ? undefined : 'p-3'} sectionNavigation={<StockTabs />}
    title={t('workOrderTransfer.title')} help={<p>{t('workOrderTransfer.intro')}</p>}>{body}</ListPage>;
  if (enabled.data === undefined) return frame(<ReadState query={enabled} errorTitle={t('workOrderTransfer.settingError', 'The work-order transfer setting could not be loaded.')} loading={{ rows: 4 }}>{() => null}</ReadState>);
  if (!enabled.data) return frame(<ListState variant="empty" icon="folder" title={t('workOrderTransfer.off.title')} sub={t('workOrderTransfer.off.sub')} />);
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
      if (asksWorkItem(l) && !l.boqItemId) next[`boq${l.key}`] = t('workOrderTransfer.errors.workItem', { item: held.get(l.itemId)!.itemName });
      const q = readQuantity(l.quantity);
      if (!isPositiveDecimal(q)) next[`qty${l.key}`] = t('form.errors.quantity');
      else if (l.itemId && held.has(l.itemId) && Number(q) > Number(held.get(l.itemId)!.quantity)) {
        next[`qty${l.key}`] = t('workOrderTransfer.errors.exceeds', { qty: formatQuantity(held.get(l.itemId)!.quantity, loc) });
      }
    }
    setErrors(next);
    if (Object.keys(next).some((k) => k.startsWith('boq'))) focusFirstInvalid();
    return Object.keys(next).length === 0;
  };

  /** Which line a work-item refusal is about, or null when the refusal is about something else: the server names no line. */
  const refusedLine = async (err: unknown): Promise<{ line: LineState; missing: boolean } | null> => {
    const refusal = parseRefusal(err);
    if (refusal?.code !== 'STK_BOQ_MISMATCH') return null;
    if (/name the work item/.test(refusal.text)) {
      // The holding changed after the form read it: read it again so the line shows its field.
      const now = (await returnable.refetch()).data;
      const line = lines.find((l) => !l.boqItemId && !(now ?? returnable.data ?? []).find((r) => r.itemId === l.itemId)?.boqItemId) ?? lines.find((l) => !l.boqItemId);
      return line ? { line, missing: true } : null;
    }
    if (!/of this project/.test(refusal.text)) return null;
    const asked = lines.filter(asksWorkItem);
    if (asked.length === 0) return null;
    const valid = asked.length > 1 ? (await workItems.refetch()).data : undefined;
    return { line: asked.find((l) => valid && !valid.some((w) => w.id === l.boqItemId)) ?? asked[0], missing: false };
  };

  const submit = async () => {
    setBusy(true); setError(''); setRefused(null);
    const input = {
      warehouseId: location, fromWorkOrderId: from, toWorkOrderId: to, note, disciplineId: null,
      lines: lines.map((l) => ({ itemId: l.itemId, quantity: readQuantity(l.quantity), boqItemId: held.get(l.itemId)?.boqItemId ?? (l.boqItemId || null) })),
    };
    try {
      const id = paper
        ? await stockWorkOrderTransferRepository.postWithProof(input, requestId.current, orgId, paper)
        : await stockWorkOrderTransferRepository.post(input, requestId.current);
      await refresh();
      toast(t('workOrderTransfer.postedToast'), '', 'success');
      navigate(`/stock/work-order-transfer/${id}`);
    } catch (err) {
      const about = await refusedLine(err);
      if (about) {
        const item = held.get(about.line.itemId)?.itemName ?? '';
        setErrors({ [`boq${about.line.key}`]: about.missing ? t('workOrderTransfer.errors.workItem', { item }) : t('workOrderTransfer.refused.outside', { project: projectName }) });
        setRefused({ key: about.line.key, missing: about.missing });
      } else setError(errorText(err));
      setConfirm(false);
    } finally { setBusy(false); }
  };

  return frame(
    <>
      <form className="max-w-3xl" onSubmit={(e) => { e.preventDefault(); if (!barReason && validate()) setConfirm(true); }} noValidate>
      <div className="rounded-card border border-border bg-surface-canvas"><div className="space-y-6 p-4 sm:p-6">
      <FormCardTitle>{t('workOrderTransfer.title')}</FormCardTitle>
      <p className="text-control text-muted-foreground">{t('workOrderTransfer.intro')}</p>
        <FormErrorStrip action={refusedText && errors[`boq${refused!.key}`] ? (
          <Button type="button" variant="outline" size="sm" onClick={() => document.getElementById(`wot-work-item-${refused!.key}`)?.focus()}>{t('workOrderTransfer.refused.goTo', { n: refusedAt + 1 })}</Button>
        ) : undefined}>{refusedText ?? (error || undefined)}</FormErrorStrip>
        {settings.isError && <Button type="button" variant="outline" onClick={() => void settings.refetch()}>{t('actions.retry')}</Button>}
        <FormGrid>
          <ProjectSearchField label={t('workOrderTransfer.project')} required statuses={['Ongoing Project']} value={projectId} selected={pickedProject}
            onChange={(v, picked) => { setPickedProject(picked); setProjectId(v); setFrom(''); setTo(''); setLocation(''); setRefused(null); setLines([blankLine(nextKey.current++)]); }}
            noneLabel={t('workOrderTransfer.projectPlaceholder')} error={errors.project} />
          <Combobox id="wot-from" searchSurface="work-order-picker" module="stock" label={t('workOrderTransfer.from')} required value={from || null} selectedOption={wos.filter((w) => w.id === from).map(woOption)[0] ?? null}
            onChange={(v) => { setFrom(v); if (v === to) setTo(''); setRefused(null); setLines([blankLine(nextKey.current++)]); }}
            loadOptions={() => Promise.resolve(wos.map(woOption))} listNote={woListNote} emptyMessage={noWorkOrders} placeholder={t('workOrderTransfer.woPlaceholder')} noun="work order" error={errors.from} />
          <Combobox searchSurface="work-order-picker" module="stock" label={t('workOrderTransfer.to')} required value={to || null} selectedOption={wos.filter((w) => w.id === to).map(woOption)[0] ?? null}
            onChange={setTo} loadOptions={() => Promise.resolve(wos.filter((w) => w.id !== from).map(woOption))} listNote={woListNote}
            disabled={!from} placeholder={t(from ? 'workOrderTransfer.woPlaceholder' : 'workOrderTransfer.fromFirst')} noun="work order" error={errors.to} />
          <WarehouseField label={t('workOrderTransfer.location')} required value={location} onChange={setLocation} helper={t('workOrderTransfer.locationHelp')}
            warehouses={places} disabled={!from} placeholder={t(from ? 'form.warehousePlaceholder' : 'workOrderTransfer.workOrderFirst')} error={errors.location} />
        </FormGrid>
        {holdsNothing && (
          <StatusNotice tone="neutral" foreground flow role="status">
            <strong className="font-semibold">{t('workOrderTransfer.nothingHeld', { from: fromWo?.wo_number ?? '' })}</strong> {t('workOrderTransfer.nothingHeldFix')}{' '}
            <Button type="button" variant="outline" size="sm" onClick={() => { setFrom(''); document.getElementById('wot-from')?.focus(); }}>{t('workOrderTransfer.chooseAnother')}</Button>
          </StatusNotice>
        )}
        <ul className="space-y-3">{lines.map((l, i) => {
          const h = l.itemId ? held.get(l.itemId) : undefined;
          return (
            <FramedListItem inset key={l.key} className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-end">
              <Combobox searchSurface="stock-item-picker" module="stock" label={`${t('form.item')} ${i + 1}`} required value={l.itemId || null}
                disabled={!from || holdsNothing} selectedOption={h ? itemOption(h) : (l.itemId && returnable.data ? { value: l.itemId, label: t('workOrderTransfer.itemGone'), wrapLabel: true } : null)} onChange={(v) => { setLine(l.key, { itemId: v, boqItemId: '' }); clearRefusal(l.key); }}
                loadOptions={() => Promise.resolve((returnable.data ?? []).map((r) => itemOption(r, `${formatQuantity(r.quantity, loc)} ${stockUnitCode(r.unitCode, t)}`)))} listNote={t('workOrderTransfer.itemsHeldOnly')}
                placeholder={t(!from ? 'workOrderTransfer.fromFirst' : holdsNothing ? 'workOrderTransfer.nothingToChoose' : 'workOrderTransfer.itemPlaceholder')} noun="item"
                helper={h ? t('workOrderTransfer.available', { qty: formatQuantity(h.quantity, loc), unit: stockUnitCode(h.unitCode, t) }) : undefined} error={errors[`item${l.key}`]} />
              <TextField label={`${t('form.quantity')} ${i + 1}`} required inputMode="decimal" value={l.quantity} onChange={(v) => setLine(l.key, { quantity: v })} error={errors[`qty${l.key}`]} />
              {lines.length > 1 && <Button variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>{t('form.removeLine')}</Button>}
              {asksWorkItem(l) && (
                <div className="sm:col-span-full"><WorkItemSelect id={`wot-work-item-${l.key}`} projectId={projectId} value={l.boqItemId} label={`${t('form.workItem')} ${i + 1}`}
                  onChange={(v) => { setLine(l.key, { boqItemId: v }); clearRefusal(l.key); }}
                  helper={t('workOrderTransfer.workItemHelp', { item: h!.itemName, from: fromWo?.wo_number ?? '' })} error={errors[`boq${l.key}`]} /></div>
              )}
            </FramedListItem>);
        })}</ul>
        <Button variant="outline" onClick={() => setLines((ls) => [...ls, blankLine(nextKey.current++)])}>{t('form.addLine')}</Button>
        <TextField label={t('form.note')} value={note} onChange={setNote} />
        {offersPaper && (
          <div className="space-y-1.5">
            <label htmlFor="wo-transfer-paper" className="block text-sm font-medium text-foreground">{t('workOrderTransfer.paper')}</label>
            <FileInput id="wo-transfer-paper" accept="application/pdf,image/png,image/jpeg,image/webp"
              aria-describedby="wo-transfer-paper-help"
              onChange={(e) => { setPaper(e.currentTarget.files?.[0] ?? null); setErrors((x) => ({ ...x, paper: '' })); }} />
            <p id="wo-transfer-paper-help" className="text-control text-muted-foreground">{paperRequired ? t('workOrderTransfer.paperRequired') : t('workOrderTransfer.paperOptional')}</p>
            {errors.paper && <p role="alert" className="text-control text-destructive-text">{errors.paper}</p>}
          </div>
        )}
      </div>
        {/* On a phone the two buttons stack, the move first. */}
        <FormBar placement="card" className="max-sm:[&>div:last-child]:flex-col-reverse max-sm:[&>div:last-child>button]:w-full" submitLabel={t('workOrderTransfer.move')} cancelLabel={t('actions.cancel')} onCancel={cancelMove} loading={busy} disabled={Boolean(barReason)} reason={barReason} />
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
