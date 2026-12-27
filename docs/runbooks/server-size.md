# Server size settings

Three database settings depend on the size of the hosted server. `scripts/server-size.mjs` holds them in one table and applies them.

| Setting | Free | Pro (Micro, 1 GB) | Supabase default | What it does |
|---|---|---|---|---|
| `connections` | 3 | 4 | 10 | The number of database connections that the API keeps open. Each one uses memory. |
| `buffer` | 50 MB | 64 MB | Not set | The shared memory of the database. A change restarts the database. Supabase accepts 50 MB or more. |
| `keepPlans` | false | false | Not set | Whether each connection keeps its query plans. Kept plans use about 40% more memory for each connection. |

## Commands

```bash
export SUPABASE_PROJECT_REF=<project ref>
export SUPABASE_ACCESS_TOKEN="$(op-get.sh supabase-pat AS credential)"

node scripts/server-size.mjs            # show the live values beside each size
node scripts/server-size.mjs pro        # show what would change, change nothing
OWNER_OK="<owner's words that name production>" node scripts/server-size.mjs pro --apply
```

## When to use each one

- Move to the paid plan: change the server size in Supabase first. Then run `pro --apply`.
- Move back to the free plan: run `free --apply` first. Then change the server size.
- Undo all three settings: run `default --apply`.

Apply a change outside working hours. The `buffer` change restarts the database, and open pages fail until it is back.

After a change, open the app, and run the command without a size to read the values back.

To support another server size, measure it first with `scripts/perf/limited-server.sh` (see "Limited server" in `scripts/perf/README.md`). Then add one line to `SIZES` in the script.

## How many people each size carries

Measured on 27 December 2026 with version 0.55.3 on a copy with the same memory limit. Four roles opened all 219 pages at random, and each person opened a page about every 17 seconds. The memory was full before the measurement.

| People at once | Free: pages with data later than 3.5 s | Pro (Micro, 1 GB): pages with data later than 3.5 s |
|---|---|---|
| 100 | 0.0% to 0.3% in seven runs, 7.5% in one | 0% |
| 150 | 0.0% and 0.4% | Not measured |
| 200 | 4.4% and 31% | 0% |
| 300 | Fails | 3.0% |
| 400 | Not measured | Fails: 37%, and reads return errors |

**Plan for 150 people on the free size and 300 on Pro.** Above that, many pages are late, and at 250 people on free or 400 on Pro the slow ones take more than 10 seconds and reads fail.

Each run lasted one minute. The memory for tables was 48 MB in the runs above 100 people. Six of the eight runs at 100 people used the live 50 MB.

Three limits of this measurement:

- The times are for the data only. The whole page with its drawing was measured at 100 people.
- The copy had 2 processors for itself. Supabase shares processors between customers and gives no guaranteed amount, so the live server can be slower.
- The free plan also has limits that are not about speed: 500 MB of database, 5 GB of traffic each month, and a pause after one week without use.
