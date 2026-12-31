import type { TFunction } from 'i18next';
import type { ListFilterDef } from '../lists/ListFilterChips';
import { repositories } from '@/src/lib/repositories';
import { crewRepository } from '@/src/lib/repositories/crews';

/** Pickers of the daily sales filters. Options are read when a picker opens (design section 9, "Speed"), never with the page. */
const PICKER_PAGE = 50;

/** A work order can be picked once a project is chosen. The project itself is a control of its own on a wide screen, so `withProject` is off there. */
export function dailySalesFilterDefs(t: TFunction, projectId: string, withProject = true, workOrderId = ''): ListFilterDef[] {
  const defs: ListFilterDef[] = withProject ? [
    {
      key: 'project', label: t('filters.project'), kind: 'select',
      loadOptions: async (query, { cursor }) => {
        const offset = Number(cursor ?? 0);
        const { rows, hasMore } = await repositories.project.searchPickerOptions({ query, offset, anyStage: true });
        return { items: rows.map((p) => ({ value: p.id, label: p.name })), nextCursor: hasMore ? String(offset + rows.length) : undefined };
      },
      resolveValues: async (ids) => (await repositories.project.identitiesByIds(ids)).map((p) => ({ value: p.id, label: p.name })),
    },
  ] : [];
  // An address may name a work order and no project: the filter stays, shows its name and can be cleared. Without a project nothing can be searched.
  if (projectId || workOrderId) {
    defs.push({
      key: 'wo', label: t('filters.workOrder'), kind: 'select',
      loadOptions: async (query, { cursor }) => {
        if (!projectId) return { items: [] };
        const offset = Number(cursor ?? 0);
        const { rows, hasMore } = await repositories.dailySiteReport.searchWorkOrders({ projectId, query, offset });
        return { items: rows.map((w) => ({ value: w.id, label: [w.wo_number, w.title].filter(Boolean).join(' · ') })), nextCursor: hasMore ? String(offset + rows.length) : undefined };
      },
      resolveValues: async (ids) => (await Promise.all(ids.map((id) => repositories.dailySiteReport.getWorkOrderChoice(projectId || null, id))))
        .flatMap((w) => (w ? [{ value: w.id, label: [w.wo_number, w.title].filter(Boolean).join(' · ') }] : [])),
    });
  }
  defs.push({
    key: 'foreman', label: t('filters.foreman'), kind: 'select',
    // Pages of 50 names: a list that is cut says so (the picker offers the next page), and typing narrows it.
    loadOptions: async (query, { cursor }) => {
      const needle = query.trim().toLowerCase();
      const people = (await repositories.dailySiteReport.listLinkPeople()).filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.code.toLowerCase().includes(needle));
      const offset = Number(cursor ?? 0);
      return { items: people.slice(offset, offset + PICKER_PAGE).map((p) => ({ value: p.id, label: p.name })), nextCursor: offset + PICKER_PAGE < people.length ? String(offset + PICKER_PAGE) : undefined };
    },
    resolveValues: async (ids) => (await Promise.all(ids.map(async (id) => ({ value: id, label: (await repositories.dailySiteReport.personName(id)) ?? id })))),
  });
  // Crews are read when the picker opens, never with the page.
  const crewLabel = (c: { id: string; name: string; code: string }) => ({ value: c.id, label: `${c.name} · ${c.code}` });
  defs.push({
    key: 'crew', label: t('filters.crew'), kind: 'select',
    loadOptions: async (query) => {
      const needle = query.trim().toLowerCase();
      return (await crewRepository.list()).filter((c) => !needle || c.name.toLowerCase().includes(needle) || c.code.toLowerCase().includes(needle)).map(crewLabel);
    },
    resolveValues: async (ids) => (await crewRepository.list()).filter((c) => ids.includes(c.id)).map(crewLabel),
  });
  return defs;
}
