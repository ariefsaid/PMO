# The waiting reads on a small server (2 January 2027)

Three reads were slow on a small server with the data of a large organisation: the home list of the office, the waiting count and the Approvals page.
Each of them holds one of the few API connections while it runs, so every other screen waits.

## How it was measured

- The data are the seeds of `scripts/perf/limited-server.sh`, in its order: large organisation, daily sales, daily profit and payment requests. The database holds 18,769 purchases and 20,000 payment requests, of which 1,425 wait.
- The database has the small server settings: 50 MB buffer, 2,184 kB for each sort, one parallel helper, no JIT and two processors.
- The memory limit of 320 MB was not applied. That part of the script needs version 2 of the Linux control groups, and this machine has version 1. So the times have no swapping in them.
- Each read ran twice in one connection as the signed-in person, with the rights of that person. The tables show the second run in milliseconds. A run stopped after 10 seconds.
- Other checks ran on the same machine during the rollback tables, so a difference of some hundred milliseconds there means nothing. The comparison with dev under "Before and after" ran alone.
- Dev is measured with the function bodies of dev on the same data. The tables of dev alone have less data, so their times would not compare.
- The payment request seed did not load at first. It wrote the list status `cancelled`, which the table does not have. It writes `recalled` now.

## Which change is the cause

**Home list (`my_home_needs`)**

| Functions | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|
| The function bodies of dev, on the same data | 817 | 1,293 | 971 | 1,526 |
| The branch | more than 10,000 | more than 10,000 | more than 10,000 | 2,240 |
| The branch without 3339 | more than 10,000 | more than 10,000 | more than 10,000 | 2,231 |
| The branch without 3338 and the later ones | more than 10,000 | more than 10,000 | more than 10,000 | 2,114 |
| The branch without 3337 and the later ones | more than 10,000 | more than 10,000 | more than 10,000 | 2,491 |
| The branch without 3336 and the later ones | more than 10,000 | more than 10,000 | more than 10,000 | 2,405 |
| The branch without 3335 and the later ones | more than 10,000 | more than 10,000 | more than 10,000 | 3,651 |
| The branch without 3331 and the later ones | more than 10,000 | more than 10,000 | more than 10,000 | 2,585 |
| The branch without 3330 and the later ones | more than 10,000 | more than 10,000 | more than 10,000 | 3,122 |

**Waiting count (`my_waiting_for_you_count`)**

| Functions | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|
| The function bodies of dev, on the same data | 722 | 1,266 | 708 | 997 |
| The branch | 7,546 | 2,470 | 1,107 | 3,123 |
| The branch without 3339 | 6,727 | 3,580 | 760 | 2,204 |
| The branch without 3338 and the later ones | 6,006 | 2,712 | 736 | 2,213 |
| The branch without 3337 and the later ones | 6,211 | 3,284 | 747 | 2,531 |
| The branch without 3336 and the later ones | 6,986 | 2,714 | 1,069 | 2,337 |
| The branch without 3335 and the later ones | 7,132 | 2,861 | 1,072 | 2,899 |
| The branch without 3331 and the later ones | 6,716 | 4,355 | 844 | 2,651 |
| The branch without 3330 and the later ones | 7,101 | 4,353 | 1,084 | 3,843 |

**Approvals page (`approvals_inbox`)**

| Functions | Finance | Executive | Admin | Project Manager |
|---|---|---|---|---|
| The function bodies of dev, on the same data | 783 | 1,570 | 1,250 | 1,176 |
| The branch | 7,270 | 2,893 | 996 | 3,163 |
| The branch without 3339 | 5,989 | 2,480 | 1,014 | 2,095 |
| The branch without 3338 and the later ones | 7,733 | 2,467 | 993 | 2,204 |
| The branch without 3337 and the later ones | 6,433 | 2,800 | 1,183 | 2,563 |
| The branch without 3336 and the later ones | 6,619 | 2,658 | 992 | 2,814 |
| The branch without 3335 and the later ones | 6,731 | 3,982 | 974 | 2,777 |
| The branch without 3331 and the later ones | 9,304 | 3,726 | 1,053 | 2,705 |
| The branch without 3330 and the later ones | 9,266 | 4,364 | 1,248 | 3,163 |

No rollback of 3330, 3331 or 3335 to 3339 brings back the times of dev. So those changes are not the cause.
The cause is the payment request work together with its data. Inside the three reads, these parts took the time:

| Part | Made in | What it did | Time inside one read |
|---|---|---|---|
| `payment_list_open_amounts` | 3235 | Joined the bills and the payments of 11,103 purchases row by row. The planner expected about 10 purchases, because it plans this function before it knows the values. | More than 40 s in the home list |
| `supplier_open_balances` | 3253 | Joined 18,401 purchases with 9,529 paid purchases row by row, which is 130 million comparisons. | 15 s in the home list |
| `payment_request_decider` | 3240, 3244 | Worked out the full list of holders for each waiting step: the budget figures of the project, and a check of each person. | 1.6 s of 2.0 s in the waiting list of an Executive, who holds 237 steps. A Finance member holds 1,520 steps and waits longer. |
| `spend_route_stand_ins` | 2951, also on dev | Prepared its query again for each purchase and each claim, also where the route has no stand-ins. | 0.4 s for 474 rows |

The first two parts are in the home list of Finance, Executive and Admin only. The third part is in all three reads, because all three ask `my_waiting_decisions`.
The suspects 3244 and "a check that runs once for each row" are confirmed. The suspects 3330, 3331, 3338 and 3339 are not.

Without the payment request data the branch was slower than dev too. Then the home list took 2.5 to 2.8 s, of which 1.9 s was the supplier part. The waiting count took 0.5 to 0.8 s and the Approvals page 0.4 to 0.7 s.

## The correction

| Migration | What changed |
|---|---|
| 3372 | `payment_list_open_amounts` and `supplier_open_balances` add up their parts in one pass. They no longer join them, so a wrong estimate of the planner costs nothing. |
| 3373 | The rule of the holders takes a set of requests: it checks each person once and reads the figures of all projects once. The waiting list uses it. The functions for one request keep their own bodies, and every decision asks the approval route. |
| 3374 | `spend_route_stand_ins` stops before its query when the route can have no stand-ins. |
| 3375 | The two rights to check a site report keep their plan on a connection. |

No function gives other rows than before, and no right changed.

## Before and after

Dev and "after" are the middle value of five new connections, which took turns. "Before" is the one run of the tables above. All times are in milliseconds.

| Role | Read | Dev, first call | After, first call | Dev, second call | Before, second call | After, second call |
|---|---|---|---|---|---|---|
| Finance | Home list | 927 | 790 | 791 | more than 10,000 | 681 |
| Finance | Waiting count | 815 | 386 | 760 | 7,546 | 318 |
| Finance | Approvals page | 906 | 491 | 812 | 7,270 | 425 |
| Executive | Home list | 1,329 | 867 | 1,106 | more than 10,000 | 768 |
| Executive | Waiting count | 1,229 | 635 | 1,093 | 2,470 | 492 |
| Executive | Approvals page | 1,315 | 663 | 1,397 | 2,893 | 555 |
| Admin | Home list | 1,173 | 969 | 1,135 | more than 10,000 | 778 |
| Admin | Waiting count | 819 | 345 | 749 | 1,107 | 296 |
| Admin | Approvals page | 978 | 673 | 1,262 | 996 | 613 |
| Project Manager | Home list | 1,467 | 572 | 1,160 | 2,240 | 491 |
| Project Manager | Waiting count | 1,117 | 539 | 1,086 | 3,123 | 428 |
| Project Manager | Approvals page | 1,162 | 652 | 1,154 | 3,163 | 555 |

The first two parts of the cause now take about 0.3 to 0.5 s together in the home list, where they took more than 40 s.

## The answers are the same

The answers of five reads were compared before and after the four migrations, as text: the three reads, `my_waiting_decisions` and `supplier_open_balances`.
The comparison used two people of each kind of role, where there are two, in two organisations. The second organisation is a copy of the first one, made for this check.
That gave 220 answers of 44 people and **0 differences**. The order was compared too, except for `supplier_open_balances`, which has no order of its own.
Sixteen of these answers are refusals, for accounts that may not read the lists. They are the same refusals as before.

## Memory of one connection

The repository has no `scripts/perf/plan-memory.mjs`. The figures are the growth of `pg_backend_memory_contexts` after the read, in MB.

| Role | Read | Before | After |
|---|---|---|---|
| Finance | Home list | 22.5 | 21.1 |
| Finance | Waiting count | 15.3 | 14.9 |
| Finance | Approvals page | 20.9 | 20.5 |
| Executive | Home list | 22.5 | 21.3 |
| Executive | Waiting count | 15.3 | 15.1 |
| Executive | Approvals page | 20.8 | 20.6 |
| Admin | Home list | 20.8 | 20.4 |
| Admin | Waiting count | 14.6 | 14.2 |
| Admin | Approvals page | 20.2 | 19.8 |
| Project Manager | Home list | 22.2 | 21.5 |
| Project Manager | Waiting count | 15.1 | 14.8 |
| Project Manager | Approvals page | 20.6 | 20.3 |

No read uses more memory than before.

## What is not done

- The whole check `limited-server.sh check free 100`, with many users at once and the memory limit, did not run. It needs the test box.
- The browser journeys and `scripts/prove.sh` did not run on this branch. The branch does not yet contain the latest `dev`.
- The field user and the foreman of the second organisation were compared only before their sign-in rows existed, so both versions refused them. The same two roles of the first organisation were compared in full.
