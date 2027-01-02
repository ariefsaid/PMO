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

## The cause

- **Supplier balances were added up for every purchase.** The totals of the home list read each bill and each payment of 18,800 purchases twice. Only 2,028 of those purchases are owed or have the state Vendor Invoiced. This took about 280 ms for Finance, Executive and Admin.
- **Approval routes were worked out without need.** The list asks the route of each waiting purchase and claim for one reason: a route to named people hides the row from everybody else. An organisation that names no approver has no such route. This took about 150 ms in the home list, and again in the waiting count.
- **The same question was asked for each row.** The right to decide a site report was asked for 300 work orders, but the answer depends on 30 projects. The holders of a payment request were worked out for 1,520 requests, but there are only a few different lists of people. Each of 5,166 ordered purchases was compared with each of 76 requesters.
- **The answer was copied at each step.** The list holds up to 6,700 rows and 2.6 MB. Each group of rows that joined it copied the whole value.

## What changed

| Migration | Change |
|---|---|
| 3380 | `supplier_open_balances` leaves out first the purchases whose bills each have one payment of exactly the whole cost. The cost of a bill is one function, `payment_bill_net`. |
| 3381 | `my_home_needs` and `my_waiting_for_you_count` read routes only when an approver is named, or when a claim is on site cash. The home list is put together once. The route stops early when nobody is named. |
| 3382 | `my_waiting_decisions` asks the right on site reports for the whole set, looks up the requester of a purchase, and makes each list of holders once. |

## Before and after

The speed of this cloud machine changes by up to 45% within minutes, also for the earlier version. So the earlier and the final version ran by turns on two copies of the same data. The quiet round has the middle value of seven calls. The two busy rounds have sixteen calls each. The values are milliseconds.

The quiet round ran before two last changes. The first one, in the supplier balances, costs about 6 ms. The second one groups the lists of holders, and its saving was not measured apart. The busy rounds have the final version.

### Home list

| Role | Quiet round: before | Quiet round: after | Busy rounds: before | Busy rounds: after | Fastest call after |
|---|---|---|---|---|---|
| Finance | 764 | 244 | 816 and 823 | 322 and 276 | 204 |
| Executive | 781 | 217 | 849 and 1060 | 259 and 238 | 168 |
| Admin | 757 | 229 | 912 and 934 | 308 and 330 | 191 |
| Project Manager | 487 | 170 | 694 and 652 | 206 and 246 | 165 |

The goal of 250 ms is met for all four roles in the quiet round. In the busy rounds it is met for the Project Manager and about met for the Executive. It is not met for Finance and Admin. The first call on a new connection takes 300 to 450 ms, because the connection makes its plans.

### Waiting count and Approvals page

| Role | Waiting count: before | Waiting count: after | Approvals page: before | Approvals page: after |
|---|---|---|---|---|
| Finance | 300 | 97 | 568 | 335 |
| Executive | 429 | 117 | 433 | 249 |
| Admin | 311 | 64 | 590 | 530 |
| Project Manager | 385 | 87 | 604 | 362 |

These are the middle values of the quiet round. The Approvals page shows the routes, so it still works them out.

### An organisation with named approvers

The routes are needed there, so less time is saved. The home list goes from 916 to 801 ms for Finance, 1027 to 686 for Executive, 1353 to 1054 for Admin and 661 to 591 for the Project Manager. These data also have many part payments and stand-ins. The largest remaining part is `get_expense_claim_approval_routes`.

### Memory of a connection

| Role | Home list: before | Home list: after | Waiting count: before | Waiting count: after | Approvals page: before | Approvals page: after |
|---|---|---|---|---|---|---|
| Finance | 24.8 MB | 19.3 MB | 17.7 MB | 11.7 MB | 23.7 MB | 23.4 MB |
| Executive | 25.0 MB | 19.5 MB | 17.7 MB | 11.8 MB | 23.7 MB | 23.5 MB |
| Admin | 23.7 MB | 17.3 MB | 16.6 MB | 9.7 MB | 22.6 MB | 22.2 MB |
| Project Manager | 24.5 MB | 20.5 MB | 16.6 MB | 11.3 MB | 22.7 MB | 22.4 MB |

The table shows what a new connection keeps after eight calls.

## The answers are the same

Twelve reads of 68 people in two organisations gave the same answer with the earlier and the final version: 816 answers and no difference. The people have every role and job role, and some are not active. One organisation names approvers with limits. The other one names nobody and has claims on site cash. Both have part payments, payments in another currency, linked documents, services, deputies and stand-ins. The pgTAP tests 3380, 3381 and 3382 keep the comparison with the earlier bodies.
