# Assistant catalog fragments

Each JSON file is an object with arrays such as `entities`, `actions`, `skips` and `recipeSources`. Add an entity with its table, bilingual descriptions and discovery terms; use `include` when a curated subset is required, and specify `sum` and `group` explicitly:

```json
{"entities":[{"key":"work","table":"work","description":{"en":"Work records","id":"Catatan pekerjaan"},
  "aliases":["work","pekerjaan"],"include":["id","name"],"sum":[],"group":[],
  "money":false,"wave":1}]}
```

An action names the fixed target and model-facing arguments, with descriptions in both languages. RPC targets and parameters must exist and be executable by the signed-in role:

```json
{"actions":[{"name":"create_work","kind":"rpc","target":"create_work","fixed":{},
  "args":[{"name":"name","param":"p_name","type":"string","required":true,"description":{"en":"Name","id":"Nama"}}],
  "description":{"en":"Create work","id":"Buat pekerjaan"},"summary":{"en":"Create {name}","id":"Buat {name}"},
  "aliases":[],"job":"work","group":"everyone"}]}
```

The generator excludes tenancy and import plumbing, idempotency keys, storage paths and links, tokens, secrets, phone numbers, and email by default. The named `contacts.email` exception preserves the existing read contract; new entities cannot claim it. Closed actions and transitions are rejected by the rules module.

Classify a selectable DAL table that should not be offered using `{"table":"table_name","reason":"internal"}` in `skips`. Allowed reasons are `erp`, `sync`, `settings`, `files`, `audit`, `internal`, `pii`, and `config`; a recipe-only source belongs in `recipeSources`.

To add a feature, add or edit its fragment, run `node scripts/gen-assistant-catalog.mjs`, and commit the generated catalog, database facts, and guide files as applicable. Run `node scripts/gen-assistant-catalog.mjs --check` to check classifications and drift; `--check-db` compares database facts and must run under `scripts/with-db-lock.sh`.
