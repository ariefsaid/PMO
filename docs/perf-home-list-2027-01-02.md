# The home list of the office on a small server (2 January 2027)

The home list (`my_home_needs`) takes 0.5 to 1 s alone and holds one of three API connections for that time. The goal is 250 ms or less for Finance, Executive, Admin and Project Manager.

## How it was measured

- The data are the seeds of `scripts/perf/limited-server.sh` in its order: large organisation, daily sales, daily profit and payment requests. That gives 20,000 payment requests and 18,000 open purchases.
- The database has the small server settings: 50 MB buffer, 2,184 kB for each sort, one parallel helper, no JIT, two processors. The memory limit of 320 MB is not applied, because this machine has version 1 of the Linux control groups.
- Each read or part ran four times in one connection, with the rights of the signed-in person. The tables show the middle value of the last three, in milliseconds.

## Where the time goes, before the correction

| Part | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|
| home | 1068 | 1012 | 708 | 481 |
| home_waits_only | 350 | 380 | 373 | 433 |
| waiting_decisions | 136 | 236 | 77 | 194 |
| material | 4 | 3 | 3 | 4 |
| acceptance | 1 | 1 | 1 | 1 |
| leave | 3 | 3 | 2 | 2 |
| medical | 2 | 2 | 2 | 2 |
| purchase_routes | 100 | 83 | 79 | 80 |
| claim_routes | 66 | 70 | 60 | 66 |
| manpower | 1 | 1 | 1 | 1 |
| billing_steps | 1 | 1 | 1 | 1 |
| wo_steps | 1 | 1 | 1 | 1 |
| closeout | 1 | 1 | 1 | 1 |
| alerts | 1 | 0 | 0 | 1 |
| supplier_totals | 280 | 294 | 261 | - |
| unbilled_wo | 8 | 8 | 7 | - |
| budget_review | 15 | 20 | 15 | - |
| count | 225 | 358 | 242 | 370 |
| approvals | 409 | 444 | 553 | 532 |
| budget_positions | - | - | - | 25 |
