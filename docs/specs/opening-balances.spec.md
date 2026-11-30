# Opening balances at go-live (#2588)

Map: #2516. Migrations `1046_opening_balances.sql` (records and rules) and `1047_cli_opening_balances.sql` (CLI tier).
Finished work orders as past records (#3234): `2903_work_order_history.sql`.

## Job

When the organisation goes live, an Admin loads where each running work order stands and what each stock
location holds, so progress, billing and stock continue from the right point instead of from zero.

## Scope

- In: per **running** (Issued) work order, progress to date per allocated contract line: quantity certified
  (accepted) and quantity already claimed (billed before go-live), with the claimed value derived at the line's rate.
  Per stock location, the counted quantity and unit cost of each item. A reconciliation report of what was loaded.
- In (#3234): per **finished** work order in the client's files, a past record: the date it finished and its total
  cost, beside its sales (the order's final value as imported), for sales against cost.
- Out: finished work orders carry no opening balance (no progress, no stock). A past record keeps totals only, not
  per-line, per-month or per-cost-category history. Pre-go-live revenue in dashboards and the management pack: those
  read invoices, and pre-go-live revenue lives in the accounting books' own opening entry.

## Rules

- **FR-OPB-001** Only an active Admin loads or reverses an opening balance.
- **FR-OPB-002** Every live opening of an organisation carries one date, the go-live date, set by its first load. It is
  never in the future. Once every opening of the organisation is reversed, the next load may set a new date. Loads of one
  organisation run one at a time, so the rule holds when two Admins load together.
- **FR-OPB-003** A work-order opening is refused unless the work order is Issued and has no acceptance (other than
  withdrawn), no live progress claim and no invoice. A location's stock opening is refused once the location has any
  stock movement. One live opening per work order and per location.
- **FR-OPB-004** The certified part is a Confirmed acceptance whose basis is `opening`, dated at go-live. Acceptances are
  cumulative, so the next real acceptance supersedes it and nothing counts twice. **Accepted exception to the
  second-person rule:** an ordinary acceptance is prepared by one person and confirmed by another; the opening acceptance
  is prepared and confirmed in one call by the loading Admin. It is accepted because it records work certified before
  go-live (outside PMO), only an Admin can make it, it is audited, and it is possible only before the work order's first
  real transaction.
- **FR-OPB-005** The claimed part counts as already invoiced work on the work order (remaining to invoice, the
  invoice cap) and as claimed and billed quantity per contract line (project billing, billing reconciliation). It
  never becomes a claim or an invoice, so nothing is sent to an ERP.
- **FR-OPB-006** The stock part is a stock document of kind `opening`, posted at go-live; its ledger rows carry kind
  `opening`. Its cost reaches no project actual (it names no project or work order). Dated movement history (in and out) loads through the same routine: `docs/specs/opening-stock-history.spec.md`.
- **FR-OPB-007** Loading and reversing are audited (`opening_balance.load`, `opening_balance.reverse`).
- **FR-OPB-008** An Admin may reverse an opening while nothing real has happened since: for a work order, no other
  live acceptance, claim or invoice; for a location, no later stock movement. Reversal removes the opening
  acceptance, stops the claimed part counting, and writes `opening_reversal` ledger rows that return the balance to zero.
  A reversed opening and its reversal are not movement: the work order or location takes a corrected opening. A stock
  reversal follows the same stock rules as a load (stock module on, inventory not owned by an ERP). A work-order reversal
  and an acceptance being prepared on the same work order run one after the other.
- **FR-OPB-009** Opening money is readable by the roles that read claims (not Engineers).

### Finished work orders (past records, #3234)

- **FR-OPB-010** Only an active Admin loads or reverses a past record (FR-OPB-001's audience).
- **FR-OPB-011** A past record is loaded onto the Draft work order imported from the client's file (`import_work_orders`,
  without contract lines), while it has no acceptance, claim or invoice in PMO. Loading closes the work order on the
  date it finished (never in the future, in the organisation's calendar). One live past record per work order.
- **FR-OPB-012** Its sales are the work order's net order value (tax taken out of an inclusive value). They count once as
  already invoiced and paid on the work order, so a finished order never shows as still to invoice; they never become a
  claim or an invoice. Its cost is a figure on the record only: it never posts to stock, the ledger or a project actual,
  and nothing is sent to an ERP. Loading is audited (`work_order_history.load`).
- **FR-OPB-013** An Admin may reverse a past record while nothing else has happened on the work order: it returns to Draft
  for a corrected load. Audited (`work_order_history.reverse`).
- **FR-OPB-014** A past record's sales, cost and margin (sales less cost) follow the live work-order money rule: Admin,
  Executive and Finance read every finished work order's; a Project Manager only those of projects they manage; Engineers,
  light accounts and other organisations none. The table and the report apply that one rule; the report is totalled per
  currency on Finance → Opening balances. Hide-prices does not reach it, as it does not reach live work-order money.

## Acceptance (owner layer: pgTAP, `supabase/tests/opening_balances.test.sql`)

- **AC-OPB-001** Given a Finance member, when they load or reverse, then it is refused.
- **AC-OPB-002** Given a Closed or Draft work order, when an Admin loads an opening, then it is refused.
- **AC-OPB-003** Given a running work order, when an Admin loads certified and claimed quantities, then a Confirmed
  `opening` acceptance dated at go-live exists and the load is audited.
- **AC-OPB-004** Given that opening, then the work order shows the claimed value invoiced once, remaining reduced by it,
  and the claimed quantity once in project billing and billing reconciliation; a claim that would bill past the
  order value is refused.
- **AC-OPB-005** Given a work order with real activity, when an Admin loads an opening, then it is refused; a second
  opening and an opening at a different go-live date are refused.
- **AC-OPB-006** Given a location with no movement, when an Admin loads counts, then on-hand quantity and value equal
  the counts once, and the ledger rows are marked `opening`; a location with a movement is refused.
- **AC-OPB-007** Given no activity since, when an Admin reverses, then the opening stops counting and is audited;
  given activity since, reversal is refused.
- **AC-OPB-008** Another organisation's Admin can neither load onto nor read these openings; an Engineer reads no opening money.
- **AC-OPB-009** The report lists every live opening with its certified value, claimed value, stock quantity and value.

Finished work orders (owner layer: pgTAP, `supabase/tests/2903_work_order_history.test.sql`; screen: `pages/finance/OpeningBalances.test.tsx`;
role job: `e2e/JOB-PC14-finished-work-order-history.spec.ts`, the Administrator):

- **AC-OPB-010** Given Finance, a Project Manager, an Executive, an Engineer, a disabled Admin or another organisation's Admin,
  when they load a past record, then it is refused and nothing is written.
- **AC-OPB-011** Given a Draft work order with no activity, when an Admin loads it with a finish date and a cost, then it is
  Closed on that date, its sales are its net order value, and the load is audited.
- **AC-OPB-012** Given that record, then the work order shows its sales invoiced once, nothing remaining and is not listed as
  still to invoice; no claim, invoice or stock ledger row exists.
- **AC-OPB-013** A running or already-billed work order, one with contract lines, a future or missing finish date, a negative,
  missing or over-precise cost, and a second record on the same order are refused.
- **AC-OPB-014** Given nothing since, an Admin reverses it and the work order is Draft again; with activity since, another
  organisation's Admin or Finance, reversal is refused.
- **AC-OPB-015** Admin, Executive and Finance read each record's sales, cost and margin (a loss is negative); a Project Manager
  reads only the projects they manage; another organisation's Admin, an Engineer and a light account read none; anon is refused.

## How an Admin loads (CLI, active Admin tier)

```
node scripts/pmo.mjs rpc load_work_order_opening '{"p_work_order_id":"…","p_as_of":"2026-12-14","p_lines":[{"boq_item_id":"…","certified_quantity":4,"claimed_quantity":3}]}'
node scripts/pmo.mjs rpc load_stock_opening '{"p_warehouse_id":"…","p_as_of":"2026-12-14","p_lines":[{"item_id":"…","counted_quantity":10,"unit_cost":5}]}'
node scripts/pmo.mjs rpc opening_balance_report '{}'
node scripts/pmo.mjs rpc reverse_opening_balance '{"p_id":"…"}'
node scripts/pmo.mjs rpc load_work_order_history '{"p_work_order_id":"…","p_closed_on":"2026-06-30","p_cost":180000,"p_note":"file row 7"}'
node scripts/pmo.mjs rpc work_order_history_report '{}'
node scripts/pmo.mjs rpc reverse_work_order_history '{"p_id":"…"}'
```
