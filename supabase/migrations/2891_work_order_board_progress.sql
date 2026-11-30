-- Speed (map #3014, read budget): the work-order list reads the three sets behind its progress column (allocation lines, the
-- contract lines they allocate, confirmed acceptances with their lines) in ONE request instead of three. Each set has the rows
-- and columns of the table read it replaces: security invoker, so the work_order_lines, boq_items, work_order_acceptances and
-- work_order_acceptance_lines row rules and column grants decide what each caller sees exactly as before. The organisation
-- filter is explicit as well. Sets are ordered by id, as the keyset reads were.
create or replace function public.work_order_board_progress()
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select jsonb_build_object(
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'work_order_id', l.work_order_id, 'boq_item_id', l.boq_item_id, 'quantity', l.quantity) order by l.id)
        from public.work_order_lines l
       where l.org_id = public.auth_org_id()), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'rate', b.rate, 'item_code', b.item_code, 'unit', b.unit,
               'earning_basis', b.earning_basis, 'description', b.description, 'discipline_id', b.discipline_id) order by b.id)
        from public.boq_items b
       where b.org_id = public.auth_org_id()
         and exists (select 1 from public.work_order_lines l where l.boq_item_id = b.id)), '[]'::jsonb),
    'acceptances', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'work_order_id', a.work_order_id, 'status', a.status,
               'lines', coalesce((select jsonb_agg(jsonb_build_object('boq_item_id', al.boq_item_id, 'quantity', al.quantity))
                                    from public.work_order_acceptance_lines al where al.acceptance_id = a.id), '[]'::jsonb)) order by a.id)
        from public.work_order_acceptances a
       where a.org_id = public.auth_org_id() and a.status = 'Confirmed'), '[]'::jsonb)
  );
$$;

revoke all on function public.work_order_board_progress() from public, anon;
grant execute on function public.work_order_board_progress() to authenticated;
