# The approval routes where approvers of spending are named (2 January 2027)

Migration 3381 leaves the approval routes out of the home list and of the waiting count when an organisation names no approver of spending.
When one person is named, both reads ask the route of every waiting purchase and every waiting claim. This page shows where that time goes.

## How it was measured

- The data are the seeds of `scripts/perf/limited-server.sh` in its order: large organisation, daily sales, daily profit and payment requests. 180 purchases and 302 claims wait for a decision.
- One Executive is named for the organisation. One Project Manager is named for the ten projects with the most waiting decisions.
- The database has the small server settings: 50 MB buffer, 2,184 kB for each sort, one parallel helper, no JIT and two processors. The memory limit of 320 MB is not applied, because this machine has version 1 of the Linux control groups.
- Each read ran alone, six times in one connection, with the rights of the signed-in person. The tables show the middle value of the last five, in milliseconds.
- The parts come from the function timers of PostgreSQL (`track_functions`), in the fourth run of a connection. The timers add some time of their own.

## Before and after the correction

"Before" is the branch with the migrations up to 3386. "After" adds 3391. The two versions ran in turns on the same database, two times each, 14 calls for each read. A cell with two numbers shows the middle value of each run.

| Read | State | Version | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|---|---|
| Home list | named | before | 391, 390 | 332, 323 | 420, 425 | 344, 369 |
| Home list | named | after | 245, 237 | 195, 191 | 257, 240 | 159, 164 |
| Home list | organisation only | after | 237 | 201 | 240 | 158 |
| Home list | nobody named | after | 219 | 176 | 217 | 146 |
| Waiting count | named | before | 266, 269 | 215, 218 | 255, 264 | 275, 496 |
| Waiting count | named | after | 113, 113 | 84, 84 | 77, 78 | 87, 88 |
| Waiting count | organisation only | after | 113 | 87 | 78 | 87 |
| Waiting count | nobody named | after | 91 | 79 | 46 | 70 |

The waiting count is well below the goal of 250 ms for every role. The home list is below it for the Executive and the Project Manager.
For Finance and Admin the home list is at the goal and not safely below it: in four runs the middle value was 231 to 267 ms for Finance and 229 to 264 ms for Admin.
Without any named person it is already about 220 ms for these two roles, so the routes now cost about 20 to 40 ms. The largest other parts are the supplier totals (about 70 ms) and the waiting decisions (about 75 ms).

The Approvals page shows the names, the reasons and the figures of every row, so it still asks each route. 3391 does not change it. It costs about 90 to 150 ms more when somebody is named.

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

## The correction (3391)

- Both reads use the route for one question: does the row wait for the caller or for other people.
- The amount and the spending change a route in one way only: the request is within its budget or it is not. So `spend_requests_waiting_for_others` asks the existing rule for both cases, once for equal requests.
- When both answers are the same for the caller, no figure is read. When they differ, the function asks the full list for those requests, as before.
- Limits by amount and claims on site cash always take the full list.
- The rule, the two lists and every decision stay as they are. Decisions still ask `spend_approval_route`.

## Proof

- `3391_who_decides_asked_once.test.sql` compares the home list and the count with the earlier bodies, for every person of two organisations and seven ways to name approvers: 0 differences.
- The large data set gives 0 differences too, for 24 people of 13 roles in four states: nobody, organisation only, projects only and both. Eight of the 48 answers of each state are refusals, and they are the same refusals as before.
- Thirteen planted faults each turn the new test red.
- Rollback down gives back the earlier functions and rights exactly, and up again gives the new ones.

## Memory of one connection

Growth of `pg_backend_memory_contexts` after the first read, in MB.

| Role | Home list before | Home list after | Waiting count before | Waiting count after |
|---|---|---|---|---|
| Finance | 21.0 | 21.0 | 14.4 | 14.4 |
| Executive | 21.3 | 18.3 | 14.5 | 10.8 |
| Admin | 20.3 | 20.3 | 13.6 | 13.6 |
| Project Manager | 21.0 | 20.9 | 13.4 | 13.8 |
