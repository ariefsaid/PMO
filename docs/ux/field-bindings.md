# Field binding check

`node scripts/check-field-bindings.mjs` reads the source of every screen and records what each form
control stores and where its options come from. It runs on the local machine. It makes no model call
and starts no browser. It does not run in CI and it is not part of `check:guards`.

## Commands

| Command (from the repository root) | What it does | Exit |
|---|---|---|
| `node scripts/check-field-bindings.mjs --self-test` | Runs the checker on the fixtures in `scripts/field-bindings-fixtures/` and compares each result with `expected.json`. | 0 when every fixture matches |
| `node --test scripts/check-field-bindings.test.mjs` | Runs the behaviour tests: failing fixtures, legitimate fixtures, indirect controls, shared change tracing, exit codes. | 0 when all pass |
| `node scripts/check-field-bindings.mjs` | Scans every file in `pmo-portal/pages` and `pmo-portal/src/components`. Prints the invalid and advisory uses. | 1 when any use is invalid |
| `node scripts/check-field-bindings.mjs --strict` | The same, and an advisory use also fails. Use it when a screen owner finishes a migration. | 1 on invalid or advisory |
| `node scripts/check-field-bindings.mjs --changed-files a.tsx,b.tsx` | Scans the changed files and their consumers only. | as above |
| `node scripts/check-field-bindings.mjs --changed <rev>` | The same, with the changed files taken from `git diff <rev>` and the working tree. | as above |
| `node scripts/check-field-bindings.mjs --rev <commit> --files <path,...>` | Reads the files from a commit, not from the working tree. Use it to scan a branch you do not merge. | as above |
| add `--json <file>` | Writes the revisioned record list. | unchanged |
| add `--no-fail` | Always exits 0. Use it to list findings. | 0 |

## Result of each use

| Status | Meaning | Exit |
|---|---|---|
| `invalid` | A definite fault proved from the source and the declaration data. | 1 |
| `advisory` | A real finding that needs a person. The usual case is a record list that grows, shown in a native select. | 0 (1 with `--strict`) |
| `unknown` | The check could not resolve the use. It never counts as valid. It stays open for a focused look (#3574). | 0 |
| `ok` | Proved from the structure, or declared as legitimate. | 0 |

## Rules

| Rule | Status | Condition |
|---|---|---|
| `typed-internal-code` | invalid | A free-text control stores a key that names another record (`projectId`, `itemCode`, `warehouseCode`). The person must choose the record from a search. |
| `free-currency` | invalid | A free-text control stores a currency key. A read-only or disabled control that shows the currency passes (`readonly-currency`). |
| `label-saved-as-id` | invalid | The option mapper stores a name, a code or a built string where the record id belongs. |
| `wrong-source` | invalid | The stored key names one record type and the options come from another. A declared binding can also name the allowed sources. |
| `wrong-currency` | invalid | A declared binding names where the currency comes from and the control does not use it. |
| `growing-native-select` | advisory | The options are records of a type that grows with the organisation and the control is a native select. |
| `bounded-as-free-text` | advisory | A status or kind is typed as free text. |
| `derived-*` | advisory | The options reach the control through a helper function, so the source is a hint. A fault found this way is advisory, never invalid. |
| `options-unresolved`, `stored-value-unresolved`, `unclassified-free-text`, `currency-choice-unresolved` | unknown | The check stopped. The reason text names the name or call where it stopped. |
| `bounded-literal`, `bounded-by-parent`, `narrative`, `external-reference-text`, `numeric`, `numeric-text`, `search-picker-stores-id`, `declared-external` | ok | Legitimate or proved. |

A component name or a label never makes a use valid. The meaning comes from the stored key, the
options source and the value each option stores. A variable called `from`, `to`, `destination` or
`picked` is judged by its options and its stored value.

## What it follows

| Case | How |
|---|---|
| Direct use of a declared control | The tag name matches `controls` in the declaration data. |
| Alias | `import { SelectField as Pick }` and `const Pick = SelectField`, also through `memo` and `forwardRef`. |
| Wrapper | A component in the same or another file that renders a control and takes `value`, `onChange` or `options` from its props. The use must pass one of them, so a page that only contains a control is not that control. |
| Generated control | A control inside `.map(...)`. The record carries `generated`. |
| Native select with `<option>` children | Literal options or a `.map` that renders `<option value={...}>`. |
| Configured field | An object with `key`, `kind: 'select' | 'text'` and no `cell` or `header`, as in the list filters. |
| Options chain | Identifier, `useMemo`, `.data`, `.filter`, `.sort`, `.map`, `?? []`, `Promise.resolve`, imported constants and a local helper. A helper that takes a declared source as an argument gives a derived source. |

## Declaration data

`scripts/field-meanings.json` holds the declared meaning:

| Part | What it declares |
|---|---|
| `controls` | Each control component and its kind (`native-select`, `search-select`, `free-text`, `narrative`, `number`, `date`, `external-reference`). A part that fixes its record type also names `entity` and `stores`. |
| `entities` | Each record type: whether it grows, the stored keys, the code keys, and the hooks that read it (`sources`). |
| `currency`, `narrative`, `external`, `bounded`, `numeric` | Stored keys that hold a governed currency, narrative text, an external reference, a bounded status and an amount or time. |
| `bindings` | An exact declaration for one use: `{ file, key, expect: { entity, stores, sources, currencyFrom } }`. A mismatch is invalid. Use it for a role, a source or a currency that no name can show. |

Add a hook to `entities.<type>.sources` when the result lists it under `undeclaredSources`.

## Output

`--json` writes `field-bindings/v1`: the Git revision, the mode, the changed files, the consumers
traced from them, `records`, `affectedRecords`, `affectedFiles`, `byOwner`, `undeclaredSources`,
`importDelta`, `errors` and `timing`. Each record names its file, line, component, parts it passed
through (`alias:`, `wrapper:`, `generated`, `config`), stored keys, entity, source, stored value kind,
status, rule, reason and `dependsOn` (every file whose change can change the result).

## Cost

| Run | What it scans | Time on the 16 December base |
|---|---|---|
| Full | 1127 files | about 2.5 s |
| Changed shared wrapper | the wrapper and its consumers (9 files) | about 1 s |

A file with more than 80 consumers is not traced. The run says so (`truncated`, `fallbackFull`) and scans
everything. A change to the declaration data or to the checker also scans everything.
`importDelta` lists a package that a changed file imports and its base did not. The central route
comparison (#3526, #3534, #3576) measures the bytes.

## Limits

- The check reads source text. It does not run the screen. A control built at run time from data it cannot see stays `unknown`.
- A hook that is not under `sources` leaves its controls `unknown`.
- Key names are hints about purpose and never proof of validity.
- A typed key that names another record is invalid even when a reviewer would have allowed it. Declare the exception in `bindings` with the reason.
