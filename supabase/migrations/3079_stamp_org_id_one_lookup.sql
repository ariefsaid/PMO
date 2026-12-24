-- 3079: the organisation stamp on a new row looks up the caller's profile once, not twice. Same organisation stamped in every case:
-- a signed-in member whose row names no organisation, or the seed organisation, gets their own organisation. Any other organisation is
-- left for the row policy to refuse. A caller with no profile (service role, table owner, no sign-in) keeps the row as it is.
-- Function name, definer status, search path and grants are unchanged. Test: tests/3079_stamp_org_id_one_lookup.test.sql.
-- Rollback: rollback/3079_stamp_org_id_one_lookup_down.sql.
-- drops: stamp_org_id() | "if auth_org_id() is not null" | The profile was looked up twice. Now once, kept in v_org (3079).
-- drops: stamp_org_id() | "new.org_id := auth_org_id();" | The profile was looked up twice. Now once, kept in v_org (3079).
create or replace function public.stamp_org_id() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := auth_org_id();
begin
  -- authenticated user (auth_org_id() not null) AND the row is relying on "no real org_id supplied"
  -- (NULL, or still the seed-org literal default) → stamp THEIR real org. An explicitly-supplied,
  -- genuinely-foreign org_id is left untouched so RLS WITH CHECK rejects it (42501) — narrow variant,
  -- see the Design note above. Service-role / table-owner / pre-auth context (auth_org_id() null) →
  -- always keep NEW.org_id (constant default or the explicitly-set value) — no-op.
  if v_org is not null
     and (new.org_id is null or new.org_id = '00000000-0000-0000-0000-000000000001') then
    new.org_id := v_org;
  end if;
  return new;
end $$;
