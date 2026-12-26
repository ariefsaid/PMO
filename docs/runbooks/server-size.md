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

To support another server size, measure it first. Then add one line to `SIZES` in the script.
