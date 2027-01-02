# Give memory back on every API connection, 2 January 2027

First numbers. The page is not complete.

One connection serves the real mix (1,961 calls in each round, 60 screens, all roles) with the settings of the small server.
`scripts/perf/connection-memory.mjs` made the table. Each row is the second round.

| Case | In contexts, MB | Ready plans, MB | Private memory, MB | Middle call, ms | Slowest 5% from, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dev | 55.9 | 7.7 | 81.0 | 1.7 | 30 |
| `discard plans` at the start of each call | 55.1 | 6.8 | 85.7 | 2.7 | 36 |
| `discard plans` at the end of each call | 55.1 | 6.8 | 85.6 | 2.8 | 35 |
| `plan_cache_mode = force_custom_plan` | 50.9 | 2.7 | 78.7 | 2.0 | 35 |
| `hash_mem_multiplier = 1` | 55.9 | 7.7 | 85.5 | 1.9 | 31 |
| `join_collapse_limit = 4` and `from_collapse_limit = 4` | 55.9 | 7.7 | 85.4 | 1.8 | 31 |

- `discard plans` may run inside a function, in a read-only transaction and as a signed-in role. It frees almost nothing: it marks the plans as old, and the database releases each one only when it makes that plan again.
- The memory of a full connection is 18.5 MB of query trees, 18.3 MB of table and index descriptions, 4.4 MB of compiled functions, 7.7 MB of ready plans, and about 25 MB that the process does not give back to Linux.
- No statement gives the query trees, the compiled functions or the descriptions back. Only a new connection does.
- `notify pgrst, 'reload schema'` makes the API close all its connections and open new ones. This is measured next.
