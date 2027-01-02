# The approval routes where approvers of spending are named (2 January 2027)

Migration 3381 leaves the approval routes out of the home list and of the waiting count when an organisation names no approver of spending.
When one person is named, both reads ask the route of every waiting purchase and every waiting claim. This page shows where that time goes.

## How it was measured

- The data are the seeds of `scripts/perf/limited-server.sh` in its order: large organisation, daily sales, daily profit and payment requests. 180 purchases and 302 claims wait for a decision.
- One Executive is named for the organisation. One Project Manager is named for the ten projects with the most waiting decisions.
- The database has the small server settings: 50 MB buffer, 2,184 kB for each sort, one parallel helper, no JIT and two processors. The memory limit of 320 MB is not applied, because this machine has version 1 of the Linux control groups.
- Each read ran alone, six times in one connection, with the rights of the signed-in person. The tables show the middle value of the last five, in milliseconds.
- The parts come from the function timers of PostgreSQL (`track_functions`), in the fourth run of a connection. The timers add some time of their own.

## The cost of one named person, before the correction

| Read | State | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|---|
| Home list | nobody named | 227 | 192 | 221 | 157 |
| Home list | named | 512 | 342 | 533 | 373 |
| Waiting count | nobody named | 93 | 78 | 46 | 69 |
| Waiting count | named | 483 | 341 | 289 | 273 |
| Approvals page | nobody named | 291 | 230 | 434 | 340 |
| Approvals page | named | 386 | 321 | 583 | 433 |

## The parts of the two lists, before the correction

**`get_procurement_approval_routes`** (180 rows)

| Part | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|
| whole list | 73 | 77 | 74 | 80 |
| figures of the projects | 0 | 0 | 0 | 0 |
| budget line figures | 0 | 0 | 0 | 0 |
| one route call for each row (all of it) | 55 | 57 | 55 | 60 |
| - of which named approvers | 21 | 22 | 21 | 23 |
| - of which the rest of the rule and the stand-ins | 34 | 36 | 34 | 38 |
| names of the person away | 9 | 9 | 9 | 9 |
| rest: read of the rows and names of people | 10 | 11 | 10 | 10 |
| access checks inside all of the above (self time) | 37 | 39 | 37 | 41 |

**`get_expense_claim_approval_routes`** (302 rows)

| Part | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|
| whole list | 157 | 153 | 159 | 213 |
| figures of the projects | 21 | 22 | 22 | 18 |
| budget line figures | 3 | 3 | 3 | 4 |
| one route call for each row (all of it) | 102 | 98 | 103 | 146 |
| - of which named approvers | 37 | 35 | 37 | 51 |
| - of which the rest of the rule and the stand-ins | 65 | 63 | 66 | 95 |
| names of the person away | 15 | 15 | 15 | 23 |
| rest: read of the rows and names of people | 15 | 15 | 16 | 22 |
| access checks inside all of the above (self time) | 73 | 70 | 73 | 97 |

None of the 180 waiting purchases belongs to a project with an Active budget, so no figures are read for them.

## The cause

Two thirds of the time is one call of the route for each row. Each call reads the approvers, the budget and the people again, and each of those reads checks the access of the caller again.
The figures of the projects are the second part, about 25 ms. The names are small.
The 180 purchases have only 37 different combinations of project, currency, requester and kind of purchase. The 302 claims have only 11 of project, currency and claimant.
