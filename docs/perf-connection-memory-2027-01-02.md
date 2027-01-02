# Give memory back on every API connection, 2 January 2027

The small server holds the database, the API and the sign-in service in 320 MB. Each of the three API connections grows to 80 to 98 MB, because it keeps something of every read that it has served.

## Result

- **New connections are the only step that gives the memory back.** Migration 3345 adds a job that asks the API for new connections every 30 seconds while the API works.
- The three connections together hold 109 MB on average instead of 210 MB. Nothing goes to disk any more, where 20 MB went before.
- No call failed because of it, and no function, figure or right changed.
- `discard plans` does not work. It frees about 1 MB.
- No setting of the role `authenticator` comes near this result.
- The renewal does not correct calls that wait for other reasons. With one processor, 20% to 24% of the screens failed or were late with and without it.

## How it works

The message `notify pgrst, 'reload schema'` makes the API open a new set of connections. It closes each old one after the call that it serves. The life of a connection is a start option of the API, which a hosted project cannot set, and this message has the same effect. `public.api_connections_renew()` sends it when an API connection is older than 20 seconds and worked in the last 30 seconds. A server without visitors is left alone.

## One connection

One connection serves the real mix: 1,961 calls in each round, all roles, with the memory settings of the small server and no prepared statements. `scripts/perf/connection-memory.mjs` made the tables.

| Step | Round | In contexts, MB | Ready plans, MB | Private in Linux, MB | Middle call, ms | Slowest 5% from, ms | All calls, s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dev | 2 | 55.9 | 7.7 | 81.0 | 1.7 | 30 | 22.2 |
| `discard plans` at the start of each call | 2 | 55.1 | 6.8 | 85.7 | 2.7 | 36 | 25.8 |
| `discard plans` at the end of each call | 2 | 55.1 | 6.8 | 85.6 | 2.8 | 35 | 25.7 |
| `plan_cache_mode = force_custom_plan` | 2 | 50.9 | 2.7 | 78.7 | 2.0 | 35 | 28.6 |
| `hash_mem_multiplier = 1` | 2 | 55.9 | 7.7 | 85.5 | 1.9 | 31 | 23.3 |
| `join_collapse_limit = 4`, `from_collapse_limit = 4` | 2 | 55.9 | 7.7 | 85.4 | 1.8 | 31 | 22.8 |
| Dev | 1 | 55.1 | 6.8 | 73.7 | 1.7 | 29 | 21.1 |
| `max_parallel_workers_per_gather = 0` | 1 | 55.1 | 6.8 | 73.4 | 1.8 | 31 | 21.6 |
| `geqo_threshold = 6` | 1 | 55.1 | 6.8 | 78.0 | 1.8 | 40 | 23.3 |
| `temp_buffers = 800kB`, `enable_memoize = off` | 1 | 55.1 | 6.8 | 74.8 | 1.8 | 33 | 21.6 |

Three cases ran at the same time on four processors, so differences of a few percent in time mean nothing. Private memory moves by about 5 MB between cases, because the C library decides what it gives back.

| A new connection after | Mean private, MB | Highest private, MB | Middle call, ms | Slowest 5% from, ms | All calls, s |
| --- | ---: | ---: | ---: | ---: | ---: |
| never | 62.5 | 73.7 | 1.7 | 29 | 21.1 |
| 500 calls | 47.7 | 66.8 | 1.8 | 30 | 21.6 |
| 200 calls | 37.3 | 55.8 | 1.9 | 32 | 22.2 |

`plan_cache_mode` or `discard plans` together with a new connection after 500 calls gains or loses 1 MB and takes 8% to 19% more time.

## The API under load

100 people, 320 MB, three API connections, 75 seconds measured after a start of 30 seconds. One run for each row. A screen counts as late after 3.5 seconds.

| Server | Renewal | Connections together, mean MB | Highest, MB | On disk, mean MB | Failed or late screens | Slowest 5% of screens from, ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 2 processors | none | 213 | 251 | 15 | 4.9% | 3494 |
| 2 processors | every 60 s | 140 | 204 | 0 | 3.3% | 1579 |
| 2 processors | every 30 s | 118 | 200 | 0 | 3.2% | 1174 |
| 2 processors, slow disk | none | 210 | 231 | 20 | 4.0% | 2991 |
| 2 processors, slow disk | migration 3345 | 109 | 182 | 0 | 3.1% | 1006 |
| 1 processor | none | 196 | 256 | 19 | 22.4% | 7035 |
| 1 processor | every 60 s | 102 | 194 | 0 | 20.4% | 7068 |
| 1 processor | every 30 s | 91 | 173 | 0 | 23.8% | 6559 |

- The 39% of failed screens on dev did not appear here. This machine is faster than the small server, and the data and load can differ from dev. So the gain in memory is proven, and the effect on that 39% is not. Repeat `scripts/perf/limited-server.sh check free 100` on the test box.
- With one processor the calls wait behind reads of half a second. `my_waiting_decisions` takes the most time of all reads in this mix.
- The differences of 1% to 3% in failed or late screens are 5 to 15 screens, which one run does not prove.
- The gateway of the local stack ran out of its 512 connections in the runs with one processor. Those failures are in the table for all three cases.

## What a renewal costs

| Measurement | Without | With a renewal every 1.5 s |
| --- | ---: | ---: |
| Small reads: calls, all with status 200 | 8,693 | 6,579 |
| Small reads: slowest 1% from, ms | 7 | 14 |
| Small reads: longest, ms | 39 | 45 |
| Reads of half a second: calls, all with status 200 | 39 | 25 |

- A call in progress finishes on its old connection.
- The API reads the list of tables and functions again at each renewal. This takes 0.35 s of one database connection, and up to 1.2 s on the busy small server. That is about 1% to 4% of one processor.
- The API process itself grows by about 15 MB, from 70 to 86 MB. The gain of 100 MB is before this.
- The first call of each read on a new connection takes the same time as a later one: 6.9 s against 6.8 s for all reads together.
- The job writes one row in the run history of the scheduler every 30 seconds. The existing purge removes them.

## Answers to the questions

1. **`discard plans`.** It may run inside a function, in a read-only transaction and as a signed-in role. It only marks the plans as old, and the database releases each one when it makes that plan again. The query trees (18.5 MB), the table and index descriptions (18.3 MB) and the compiled functions (4.4 MB) stay. Planning again costs about 1 ms for each call and 13% to 16% of the total time.
2. **Only when the connection is large.** This cannot help `discard plans`, which frees nothing on a large connection either. A count of calls in a session setting costs 0.005 ms. The real size comes from `pg_backend_memory_contexts` and costs 0.3 ms on a new connection and 2 ms on a full one, but a signed-in role may not read it. The renewal uses the age of the connection and its last work, outside every request, so no read pays for a test.
3. **Where it hangs.** The API has a function that runs before each request, `api_client_request_guard` (0222). It decides what an API client may call, so it was not changed. A job of the scheduler does the same without a cost for each call, and when it fails the API works as before.
   - A connection that closes itself is not safe. With a short `idle_session_timeout` the API answered three of four calls with 503.
4. **Memory that the process does not give back.** It is about 25 MB on a full connection. On a new connection `get_project_overview_read` leaves the most (26 MB), then `get_expense_claim_approval_routes` (18 MB), `get_project_finances` (16 MB), `get_work_order_performance` (14 MB) and `get_executive_dashboard` (12 MB). Later reads use this memory again, so it does not add up. Smaller steps make it worse: the approval routes end at 30.7 MB instead of 26.3 MB, and the project overview at 39.3 MB instead of 29.4 MB.
5. **Settings.** The table shows them. `force_custom_plan` holds 5 MB less in contexts and takes 29% more time. The others hold nothing less.

## Before production

- The renewal depends on how the API handles `reload schema`. It was measured with PostgREST 16.5. On another version, check that the process numbers of `authenticator` in `pg_stat_activity` change after the message. When they do not change, nothing breaks and nothing is gained.
- To stop it without a migration: `select cron.unschedule('api-connections-renew');`
