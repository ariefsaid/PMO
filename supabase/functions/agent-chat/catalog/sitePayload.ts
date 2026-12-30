type Values = Record<string, unknown>;
const records = (value: unknown) => value as Values[];

export function buildSitePayload(name: string, args: Values, requestId: string): Values | undefined {
  if (name === 'save_material_request_draft') return {
    p_request_id: args.request ?? null,
    p_header: { work_order_id: args.workOrder, needed_by: args.neededBy ?? null, to_warehouse_id: args.toWarehouse ?? null, note: args.note ?? null, ...(args.section ? { section_id: args.section } : {}) },
    p_lines: records(args.lines).map((line) => ({ item_id: line.item, quantity: line.quantity, over_plan_reason: line.reason })),
    p_client_request_id: requestId,
  };
  if (name === 'save_site_report_draft') return { p: {
    id: args.report ?? null, ...(args.report && args.expectedRevision ? { expected_revision: args.expectedRevision } : {}), client_request_id: requestId, work_order_id: args.workOrder, work_date: args.workDate,
    variant_id: args.variant ?? null, start_time: args.startTime || null, end_time: args.endTime || null,
    weather_id: args.weather ?? null, weather_note: args.weatherNote ?? null, note: args.note ?? null,
    ...(args.crew !== undefined ? { crew_id: args.crew } : {}), ...(args.person !== undefined ? { person_id: args.person } : {}), ...(args.foreman !== undefined ? { foreman_person_id: args.foreman } : {}), ...(args.area !== undefined ? { area_id: args.area } : {}),
    progress: records(args.progress).map((line) => ({
      ...(line.id ? { id: line.id } : {}),
      work_order_line_id: line.workOrderLineId ?? null, sub_stage: line.subStage || null, quantity: line.quantity ?? null,
      ...(line.description ? { description: line.description } : {}),
      ...(line.sectionId !== undefined ? { section_id: line.sectionId || null } : {}),
      // Sent only when given: a key the assistant leaves out keeps the stored value, an empty one clears it.
      ...(line.subArea !== undefined ? { sub_area: line.subArea || null } : {}),
      ...(line.scopeOfWork !== undefined ? { scope_of_work: line.scopeOfWork || null } : {}),
      ...(line.remark !== undefined ? { remark: line.remark || null } : {}),
    })),
    idle: records(args.idle).map((line) => ({ minutes: line.minutes, reason_id: line.reasonId })),
    consumables: records(args.consumables).map((line) => ({ stock_item_id: line.stockItemId, quantity: line.quantity, ...(line.workOrderLineId ? { work_order_line_id: line.workOrderLineId } : {}) })),
  } };
  if (name === 'raise_quantity_change') return {
    p_work_order_id: args.workOrder, p_client_request_id: requestId,
    p_lines: records(args.lines).map((line) => ({ boq_item_id: line.boqItemId, requested_quantity: line.requestedQuantity, reason: line.reason })),
    p_note: args.note ?? null,
  };
  return undefined;
}
