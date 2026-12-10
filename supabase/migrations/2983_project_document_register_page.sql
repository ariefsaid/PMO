create collation public.document_register_natural (provider = icu, locale = 'und-u-ks-level1-kn-true', deterministic = false);

-- The caller's existing document row rules also apply to the page, counts and related rows.
create function public.project_document_register_page(p_project_id uuid, p_options jsonb)
returns jsonb
language sql stable security invoker
set search_path = public
as $$
with visible as materialized (
  select d.* from public.project_documents d where d.project_id = p_project_id
), filtered as materialized (
  select d.*, exists (select 1 from visible child where child.parent_document_id = d.id) as earlier
  from visible d
  where (
    coalesce(trim(p_options->>'search'), '') = '' or
    exists (select 1 from unnest(array[d.title, d.code, d.category,
      p_options->'categoryLabels'->>d.category,
      case when d.ms_item_kind = 'folder' and d.source = 'onedrive' then '' else d.status::text end,
      case when d.ms_item_kind = 'folder' and d.source = 'onedrive' then '' else p_options->'statusLabels'->>d.status::text end,
      case when d.revision is not null then concat_ws(' ', p_options->>'revisionLabel', d.revision) end
    ]) term where strpos(lower(term), lower(trim(p_options->>'search'))) > 0)
  )
  and (coalesce(p_options->>'category', '') = '' or d.category = p_options->>'category')
  and (coalesce(p_options->>'status', '') = '' or (d.status::text = p_options->>'status' and (d.source is distinct from 'onedrive' or d.ms_item_kind is distinct from 'folder')))
  and (coalesce(p_options->>'source', '') = '' or case when p_options->>'source' = 'onedrive' then d.source = 'onedrive' else d.source is distinct from 'onedrive' end)
), ordered as (
  select * from filtered d
  order by
    case when coalesce((p_options->>'grouped')::boolean, false) then lower(coalesce(p_options->'categoryLabels'->>d.category, d.category)) end,
    case when coalesce(p_options->>'sortDirection', 'asc') = 'asc' then lower(case p_options->>'sortKey' when 'category' then coalesce(p_options->'categoryLabels'->>d.category, d.category) when 'status' then d.status::text else d.title end) collate public.document_register_natural end asc,
    case when p_options->>'sortDirection' = 'desc' then lower(case p_options->>'sortKey' when 'category' then coalesce(p_options->'categoryLabels'->>d.category, d.category) when 'status' then d.status::text else d.title end) collate public.document_register_natural end desc,
    earlier, d.id
  limit least(greatest(coalesce((p_options->>'pageSize')::int, 50), 1), 100)
  offset (greatest(coalesce((p_options->>'page')::int, 1), 1) - 1) * least(greatest(coalesce((p_options->>'pageSize')::int, 50), 1), 100)
), related as (
  select v.* from visible v where v.id in (select parent_document_id from ordered)
    or v.parent_document_id in (select id from ordered)
    or v.id = (case when p_options->>'drawerId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p_options->>'drawerId')::uuid end)
    or v.id = (select parent_document_id from visible where id = (case when p_options->>'drawerId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p_options->>'drawerId')::uuid end))
    or v.parent_document_id = (case when p_options->>'drawerId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p_options->>'drawerId')::uuid end)
)
select jsonb_build_object(
  'rows', coalesce((select jsonb_agg(to_jsonb(o) - 'earlier') from ordered o), '[]'::jsonb),
  'total', (select count(*) from filtered),
  'registerTotal', (select count(*) from visible),
  'categories', coalesce((select jsonb_agg(category order by category) from (select distinct category from visible) c), '[]'::jsonb),
  'folders', coalesce((select jsonb_agg(v) from visible v where v.work_order_id is null and v.source = 'onedrive' and v.ms_item_kind = 'folder'), '[]'::jsonb),
  'lineage', coalesce((select jsonb_agg(r) from related r), '[]'::jsonb),
  'drawer', (select to_jsonb(v) from visible v where v.id = (case when p_options->>'drawerId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p_options->>'drawerId')::uuid end)),
  'missing', (select count(*) from visible where status::text = 'Missing'),
  'expired', (select count(*) from visible where status::text = 'Expired')
);
$$;
revoke all on function public.project_document_register_page(uuid, jsonb) from public;
grant execute on function public.project_document_register_page(uuid, jsonb) to authenticated;
