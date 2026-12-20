-- Refuse to remove a later replacement of this API. DROP without CASCADE also protects dependants.
do $$
declare v_definition text;
begin
  select pg_get_functiondef(to_regprocedure('public.purchase_list_page(timestamp with time zone,uuid,jsonb)')) into v_definition;
  if v_definition is null or position('v_restricted := not (v_order or v_case)' in v_definition) = 0 then
    raise exception '3023 rollback: purchase_list_page is absent or has changed';
  end if;
  drop function public.purchase_list_page(timestamptz, uuid, jsonb);
end $$;
