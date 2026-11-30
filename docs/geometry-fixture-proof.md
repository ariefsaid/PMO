# Dashboard fixture source equivalence

The home uses `useHomeNeedsSnapshot` through `useNeedsYou.sourceRead`. `useCompanyFigures` disables its standalone dashboard query when this reader is supplied. The geometry fixture must provide its synthetic large values through this read too.

The only definition of `my_home_needs` in migrations is `supabase/migrations/2850_home_needs.sql`. Its dashboard source is constructed directly as:

```sql
v_sources := v_sources || jsonb_build_object('dashboard', public.get_executive_dashboard());
```

Thus, on the same transaction snapshot and caller, the dashboard payload equals the standalone function result, with no transformation. The fixture replaces only that source and retains all queue sources, counts and failure signals. The existing amount, containment, width and language oracles remain unchanged.
