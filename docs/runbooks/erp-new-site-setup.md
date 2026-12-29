# Set up a brand-new ERP for a client

Platform staff do this work once for each new client, at onboarding. No client user does any step on this page, and no client user is asked to (`OQ-ECX-3`, section 8 of the #1599 plan). Everything here is generic. Write no client name, site address, setting value, key or key location into this page.

The page covers ERPNext in full. For Odoo, read [section 8](#8-odoo) and then the [Odoo client setup](odoo-client-setup.md).

## How to read the "Checked" marks

| Mark | Meaning |
|---|---|
| **Bed v15 + v16** | Recorded on the local ERPNext test sites, versions 15 and 16. |
| **Bed v15** | Recorded on the version 15 test site only. |
| **Code only** | PMO's code states or enforces the rule. The ERP side is **not verified on a bed**. |
| **Not verified on a bed** | No recorded test. Check the result by hand and do not assume it. |

The recordings are the JSON files in `pmo-portal/src/lib/adapterSeam/erpnext/__fixtures__/`, called "fixtures" below. In the tables, a path that starts with `adapterSeam/` is under `pmo-portal/src/lib/`, and a bare file name is in the ERPNext adapter folder, `pmo-portal/src/lib/adapterSeam/erpnext/`. A path that starts with `external-` is under `supabase/functions/`. The locale files are in `pmo-portal/public/locales/en/`. The plan is no longer in the tree. Read it with `git show e1cd6e1dd:docs/plans/2026-11-16-erp-connect-any-time.md`. Its sections 10 and 11 hold the test findings.

The real roles of a client's own service user were never tested (plan, section 10). Treat the role table in section 6 as the starting set and prove it on each site with section 7.

## Order of work

Do the sections in this order. The company must exist before its accounts, the accounts before the taxes, and a current fiscal year before the first posting.

1. Site
2. Company
3. Chart of accounts
4. Taxes
5. Fiscal years
6. Service user
7. Connect and check

## 1. Site

| Step | Why | Source | Checked |
|---|---|---|---|
| Use ERPNext 15 or 16. | PMO refuses any other major version and activates nothing. | `external-set-company/index.ts`, `binding.ts` (`SUPPORTED_VERSION_MAJORS`) | Code only |
| Serve the site over public `https`. | PMO refuses plain `http` and private addresses. | `external-connect/index.ts` (`validateErpNextCredentials`) | Code only |
| Complete the ERPNext setup wizard. | It creates the first company and its chart. Section 2 lists what to choose. | #1599 plan, section 7, G-10 | Not verified on a bed |
| Set the number format and currency precision in System Settings before any posting. | PMO reads both to decide how many decimals an amount has. | `adapterSeam/erpnext/erpLineRounding.ts` | Code only |
| Check that at least one non-group Supplier Group, Customer Group and Item Group exists, and that the unit `Nos` exists. | PMO files each new vendor, client and item under a non-group group, and creates items in `Nos`. With no such group the send is refused. | `adapterSeam/erpnext/connectAdapter.ts` (`defaultGroup`, `createBody`) | Code only |
| If parties must have numbered IDs, save Buying Settings and Selling Settings with the naming choice `Naming Series`. | Saving the two settings pages is what sets the site-wide default. | [Operator runbook](../operator-runbook.md), "ERPNext party creation" | Not verified on a bed |

## 2. Company

| Step | Why | Source | Checked |
|---|---|---|---|
| Create the company with its name, abbreviation, default currency and country. | These four fields are what the test journeys send to create a company. ERPNext adds the abbreviation to account names. | `pmo-portal/e2e/serial/_ecaHelpers.ts` (`createBenchCompany`), fixture `accountCreate.json` | Bed v15 |
| Agree the currency and the abbreviation with the client's accountant first. | Both are used by every later record. How far ERPNext lets you change them later was not tested. | None | Not verified on a bed |
| Use one ERP company for one PMO organisation. | PMO binds one company and states it on every document it sends. | `adapterSeam/erpnext/bodies/shared.ts` | Code only |

## 3. Chart of accounts

ERPNext creates the chart together with the company. The test sites used the **Standard** chart (fixtures, `_meta.bed`). A country chart is **not verified on a bed**.

The accountant decides the chart. PMO never creates a group account, a tax account or a company. It can add one kind of account: an expense account under an expense group that a Finance user or Admin picks (`OQ-ECX-1`).

Make sure that these posting accounts exist. Each must be enabled, must not be a group, and must belong to this company.

| Account | ERP type it needs | Used for | Source | Checked |
|---|---|---|---|---|
| Vendor payable | Account type Payable | Company default | `adapterSeam/companyDefaults.ts` (`kindProblem`) | Code only |
| Cash | Account type Cash | Company default | Same | Code only |
| Bank | Account type Bank | Company default. The company can have no bank account yet, so add one. | Same, and the `noBankAccount` text in `administration.json` | Code only |
| Default expense | Root type Expense | Company default | Same | Code only |
| Cost centre (not an account) | Not a group | Company default | Same | Code only |
| Client receivable | Account type Receivable | Default for client invoices | `external-set-company/setup.ts` (`save-defaults`) | Code only |
| One direct-cost account for each budget category in use | Root type Expense, in the direct-cost group | Budgets and project costs | `DD-SETUP-1` in `docs/decisions.md` | Bed v15 + v16 for the create itself |
| Client advances | A liability | The income account of the down-payment item | `commonPages.json` (`downPaymentUnverified`) | Not verified on a bed |
| Tax accounts | See section 4 | Taxes | Section 4 | See section 4 |

**ERPNext does not check the type of a company default.** It accepts a receivable account as the payable default, and it accepts a cost centre of another company (fixture `companyDefaults.json`, Bed v15 + v16). PMO checks the type when the default is set from PMO. If you set a default inside ERPNext, check the type yourself.

Also create at least one enabled **Activity Type**. PMO needs a default one before it can send timesheets (`adapterSeam/erpnext/bodies/timesheet.ts`, Code only).

## 4. Taxes

PMO never creates a tax or a tax template (#1599 plan, section 7, G-9). Take every rate and account from the client's accountant.

### Tax on client invoices

| Step | Why | Source | Checked |
|---|---|---|---|
| Create one Sales Taxes and Charges Template for the company. Mark it as the default and leave it enabled. | PMO reads the company's enabled default template and copies its rows. With no default, PMO refuses a billing-claim invoice that carries tax. | `adapterSeam/erpnext/erpSalesTaxRows.ts` | Code only |
| Use only `On Net Total` rows. Give each row an account and a rate of zero or more. | PMO refuses any other row, an incomplete row and a negative rate. | Same | Code only |
| Do not put client withholding in the template. | It is recorded on the receipt, not on the invoice. | Same | Code only |

### Tax on supplier bills

A template is optional here. By default, a PMO user enters the tax amounts from the supplier's bill and PMO sends them as fixed rows ([ADR-0084](../adr/0084-vendor-bill-tax-entered-amounts.md)). The rows land as stated on Bed v15. The same check on version 16 is **not verified on a bed**.

| Step | Why | Source | Checked |
|---|---|---|---|
| Create an input VAT account (asset). | It takes the VAT on a supplier bill. | `adapterSeam/erpnext/erpPurchaseTaxRows.ts`, `commonPages.json` (`vendorTaxIntro`) | Bed v15 |
| Create a payable account (liability) for each withholding type the client uses. PMO has two: PPh 23 and PPh 4(2). | PMO refuses a withholding account that is not a liability. | `erpPurchaseTaxRows.ts` (`usableAccount`) | Bed v15 for PPh 23. PPh 4(2) is not verified on a bed |
| If the client wants a purchase template, use only `On Net Total` rows. A withholding row must be `Deduct`, count in `Total` only, not be included in the item price, and post to a liability. The withholding rates must add up to less than 100%. | PMO refuses any other shape. | `erpPurchaseTaxRows.ts` (`rowRefusal`, `resolvePurchaseTaxRows`) | Bed v15 for one template with VAT and PPh 23 |

### Tax that clients withhold

Create an asset account for income tax that clients withhold from their payments. PMO needs it before a receipt with withholding is recorded (`commonPages.json`, `withholdingIntro`; `adapterSeam/erpnext/dispatchRevenue.ts`). Code only.

After the connection is active, an Admin picks these accounts in **Administration → Accounting**, under **Supplier bill tax accounts** and **Receipt withholding**.

## 5. Fiscal years

| Step | Why | Source | Checked |
|---|---|---|---|
| Create an enabled fiscal year that covers today, and add this company to its company rows. | ERPNext refuses to submit a posting on a date with no year. PMO creates only the *next* year, never the current one. | Fixtures `fiscalYear.json` and `openingEntry.json`; `adapterSeam/erpnext/fiscalYear.ts` (`no-current-year`) | Bed v15 + v16 |
| Also create a year for each earlier period that opening balances or imported history will use. | The same refusal applies to any posting date. | Fixture `openingEntry.json` | Bed v15 + v16 for the refusal |
| Make the year exactly one year long. Set the short-year flag if it is not. | ERPNext refuses other lengths. | Fixture `fiscalYear.json` | Bed v15 + v16 |
| Leave exactly one enabled year for the company on any date. | PMO stops when two years could apply. | `fiscalYear.ts` (`ambiguous-overlap`) | Code only |

**Overlap rules differ by version** (fixture `fiscalYear.json`):

- On both versions, two years of the same company cannot overlap.
- On version 15, a company year cannot use the same dates as a year with no company rows, or the same dates as another company's year.
- On version 16, both of those are accepted.

**The next year.** PMO creates the next year for this company when the current one ends within 45 days (`adapterSeam/fiscalYearEnsure.ts`, `FISCAL_YEAR_LEAD_DAYS`). The service user needs the System Manager role for this. Grant it before the 45 days start, for this reason:

- PMO sends the create once. If ERPNext refuses it, PMO holds the task and does not send it again (`supabase/functions/erpnext-sweep/fiscalYear.ts` and its test file). Code only.
- A later role grant alone does not restart it. Create the year by hand in ERPNext, with this company in its rows.
- After a refused create, the code has no step that clears the checklist line (`supabase/functions/erpnext-sweep/fiscalYear.ts`). Code only. Expect the line to stay after the year exists.

## 6. Service user

Create one ERPNext user for PMO, used by nothing else. Generate an API key and secret for it. Give the pair straight to the person who connects. Handle it with the credential procedure named in the [operator runbook](../operator-runbook.md) and record it nowhere else.

**The starting set of roles.** This is the set the test user held (fixtures, `_meta.apiUsers`):

- Accounts Manager and Accounts User
- Purchase Manager and Purchase User
- Purchase Master Manager
- Sales Manager and Sales User
- Stock Manager and Stock User
- Projects Manager and Projects User
- HR Manager and HR User
- System Manager

Add **Sales Master Manager** when PMO creates clients (see the table).

**System Manager is a wide grant.** It gives far more than PMO uses. Tell the client owner why it is needed and get their agreement first. The setup checklist describes a narrower grant: Read and Create on the Fiscal Year document type (`pmo-portal/src/components/integrations/ErpSetupChecklist.tsx`). That narrower grant is not verified on a bed.

### The role for each connect step

"In the set" means that the step worked for a user who held several roles together. The single role that allows it was not isolated.

| Connect step | What PMO does in ERPNext | Role or permission | Source | Checked |
|---|---|---|---|---|
| Connect | Asks ERPNext who the key belongs to | An enabled user. No role is named. | `external-connect/index.ts` | Not verified on a bed |
| Select Company, Activate | Reads the company list, the version, and the document types listed below | Read on each one | `external-companies/index.ts`, `adapterSeam/erpnext/binding.ts` (`activationReadPermScope`) | Role not verified on a bed |
| Financial statements | Reads and runs Trial Balance, Profit and Loss Statement and Balance Sheet | Access to the three reports. System Manager is not needed. | `binding.ts`, [environments](../environments.md) "statement metadata" | Role not verified on a bed |
| Choose information to keep updated | Reads the document types of that area | Read on each one | `external-set-company/setup.ts` (`employErpDomain`) | Role not verified on a bed |
| Set company accounts | Updates the Company | **Accounts Manager** | Fixture `companyDefaults.json` | Bed v15 + v16 |
| Add a direct-cost account | Creates an Account | **Accounts Manager** | Fixture `accountCreate.json` | Bed v15 + v16 |
| Send vendors | Creates a Supplier | **Purchase Master Manager**. System Manager does not replace it. | Fixture `openingEntry.json` | Bed v15 + v16 |
| Send clients | Creates a Customer | **Sales Master Manager** | [Operator runbook](../operator-runbook.md), "ERPNext party creation" | Not verified on a bed. The fixture `openingEntry.json` notes that the test user created a Customer, and its set does not list this role. Another role may be enough. |
| Send projects | Creates a Project | In the set: Projects Manager, Projects User | `connectAdapter.ts` (`createBody`) | Role not verified on a bed |
| Send items | Creates an Item | None named in the code | `connectAdapter.ts` (`createBody`) | Role not verified on a bed |
| Any vendor, client or item send | Reads Buying, Selling or Stock Settings and the group lists | Read on each one | `connectAdapter.ts` (`defaultGroup`) | Role not verified on a bed |
| Bring in parties (`erpnext-onboard`) | Creates the received-date field on Sales Invoice, and turns on negative item rates in Selling Settings | **System Manager** for the field. The right to edit Selling Settings for the switch. | `erpCustomFields.ts`, `erpSellingSettings.ts` | Not verified on a bed |
| Next fiscal year | Creates a Fiscal Year | **System Manager**. Accounts Manager is refused. | Fixture `fiscalYear.json` | Bed v15 + v16 |
| Purchases | Creates and submits requests, orders, receipts and bills | In the set: Purchase and Stock roles, Accounts roles | `adapterSeam/erpnext/doctypeRegistry.ts` | Role not verified on a bed |
| Payments and receipts | Creates and submits a Payment Entry | In the set: Accounts roles. System Manager is not needed. | Fixture `openingSettle.json` | Bed v15 + v16 |
| Client invoice PDF | Prints a Sales Invoice | **Accounts User** (Read and Print) | `git show e1cd6e1dd:docs/spikes/2026-10-07-erpnext-invoice-pdf.md` | Bed v15 |
| Timesheets | Reads Employee, creates a Timesheet | Not named in the code | `adapterSeam/erpnext/bodies/timesheet.ts` | Role not verified on a bed |
| Budgets | Creates, submits and cancels a Budget | Not named in the code | `adapterSeam/erpnext/bodies/budget.ts` | Role not verified on a bed |
| Expense postings and journals | Creates and submits a Journal Entry | In the set: Accounts roles | `doctypeRegistry.ts` | Role not verified on a bed |
| Purchase import and progress claims | Reads System Settings for the amount scale | Read on System Settings | `erpLineRounding.ts`, [PMO CLI](pmo-cli.md) `source_settings_unreadable` | Role not verified on a bed |

**Employees.** PMO cannot create an Employee in ERPNext (`adapterSeam/erpnext/workflowDeclarations.ts`, `employee.send`). Platform staff add each person who records time or claims expenses. This needs the **HR Manager** role (fixture `employeeCreate.json`, Bed v15 + v16). Always state the company, because ERPNext otherwise uses the user's default company without a message.

### What the user must be able to read at activation

PMO checks these reads before it activates, and refuses with the names it could not read (`binding.ts`, `feedKinds.ts`). An area that is added later is checked when it is added.

| Area | Document types |
|---|---|
| Always | GL Entry, Payment Ledger Entry, Account, Company, Accounts Settings, Currency, Finance Book, Fiscal Year |
| Companies | Supplier, Customer, Contact |
| Procurement | Material Request, Request for Quotation, Supplier Quotation, Purchase Order, Purchase Receipt, Purchase Invoice, Payment Entry |
| Revenue | Sales Invoice, Payment Entry |
| Timesheets | Timesheet, Employee |
| Expenses | Journal Entry, Payment Entry, Employee |

**The check covers reading only.** A missing right to create shows up later, when PMO first sends a record. That is why section 7 sends one of each.

## 7. Connect and check

No bed journey covers the real connect form, because the test site is not on public `https` (header of `pmo-portal/e2e/serial/AC-ECA-050-connect-empty-erp.spec.ts`). Steps 1 and 2 are therefore not verified on a bed.

1. Check that the organisation's plan includes the ERP connection (`erp_sync`). Without it the connect is refused.
2. In **Administration → Organization integrations**, choose **Connect ERPNext**. Enter the **Instance URL**, **API Key** and **API Secret**. An Admin of the organisation or an Operator working in that organisation can do this.
3. Choose **Select Company**, pick the company and choose **Activate**. If PMO names document types it cannot read, correct the role and activate again.
4. If PMO warns that financial statements are unavailable, give the user access to the three reports.
5. Work through the setup checklist. These steps need an Admin: the information to keep updated, the company accounts, and the activity type and receivable account.
6. In **Administration → Accounting**, link each budget category in use to its account and pick the tax accounts from section 4.
7. Open **Match records**, review the proposals and choose **Accept all**. The journey `AC-ECA-050` covers this from an empty company: vendors, projects, items and one new purchase order.
8. Check in ERPNext that one vendor, one client, one project and one item arrived under the right company. A vendor that does not arrive usually means that Purchase Master Manager is missing.
9. After the next full sync, check that the checklist shows no fiscal-year line. The full sync can take up to an hour.

### When a role or a record is missing

Each of these is an **Operator task**. Do not pass it to the client, even where the screen text says "Ask your Admin".

| What PMO shows | Cause | Operator action |
|---|---|---|
| "The ERPNext integration user cannot read: …" | A read is missing at activation | Give the user read access to each named type. Activate again. |
| "Could not employ this domain…" | A read is missing for that area | Give read access to the types in section 6. Try again. |
| "Next fiscal year": grant Read and Create on Fiscal Year | ERPNext refused to let the user **read** fiscal years | Correct the role. PMO checks again on the next sync. |
| "Next fiscal year": PMO could not confirm the next fiscal year | ERPNext refused the **create**, or its answer was lost | Look for the next year in ERPNext first. If it is absent, create it by hand (section 5). Correct the role for the following year. |
| "Next fiscal year": add or enable a Fiscal Year covering today | No enabled year covers today for this company | Create or enable it (section 5). |
| "Next fiscal year": review the disabled Fiscal Year | A disabled year has the next year's dates | Decide with the accountant whether to enable it. PMO never enables it. |
| "Next fiscal year": correct date ranges and company assignments | More than one year could apply | Leave one enabled year for each date. |
| A vendor or client stays unsent | A master role is missing, or there is no non-group group | Check Purchase Master Manager and Sales Master Manager, then section 1. |
| "PMO cannot read Selling Settings…" on a claim | The user cannot read Selling Settings | Give read access, then raise the invoice again. |

Sources: `common.json` (`missingReads`), `administration.json` (`integrations.fiscalYear`), `ErpSetupChecklist.tsx`, `dispatchRevenue.ts`.

## 8. Odoo

Platform staff also provision a new Odoo database. The full steps are in [Odoo client setup](odoo-client-setup.md) and [Odoo client invoices and receipts](odoo-client-revenue.md). The test results are in the [Odoo test findings](../research/2026-10-31-odoo20-dev-bed-verification.md), under the codes shown here.

| Topic | What to do | Checked |
|---|---|---|
| Company and chart | Create the company with its country, then load the country chart on it. PMO never creates accounts. | Odoo bed: the probe did this with the Indonesian chart |
| Taxes | The Indonesian chart holds purchase VAT but no PPh 23 or PPh 4(2) tax. Add those the client uses, on a liability account. | Odoo bed (V-OPP6, partial) |
| Default sales tax | Pick it by its record, not by its name. The stock names do not match the rates. | Odoo bed (V-OCI5) |
| Fiscal year | Set the last day and month of the year on the company. Odoo has no fiscal-year record for PMO to create, and PMO's next-year step is not built for Odoo (`adapterSeam/odoo/workflowDeclarations.ts`). | Odoo bed for the two fields (V-ODA4). Changing them is not verified on a bed |
| Service user: purchases | Purchase User, Inventory User and Billing | Odoo bed (V-OPP10) |
| Service user: client invoices | Billing and Access Rights. Access Rights is an elevated grant, so the client owner reviews it first. | Odoo bed (V-OCI14) |
| Service user: ledger reads | Billing is enough | Odoo bed (V-ODA10) |
| Service user: project cost accounts | The right to read and create analytic accounts and plans | Role not verified on a bed |

These are the smallest sets that were tested on that site. They are not proof for a customised Odoo.
