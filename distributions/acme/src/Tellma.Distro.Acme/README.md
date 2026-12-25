# Tellma.Distro.Acme

Acme's composition library: `AcmeComposition.Slug` (`acme`) and `AcmeComposition.Compose`, the one
composition method both hosts run. The web host passes it to `AddTellma`, the migrator to
`TellmaMigrator.RunAsync`, so the two build the same model and the migrations the migrator applies
are the ones the web host reads.

It composes the Azure defaults (`UseAzureDefaults`: email, blobs and imaging), the general ledger
(`GlFeature`) with Acme's center leaf `MyCenter` in place of GL's `Center`, Acme's own feature, and
the two languages Acme serves. The library references no ASP.NET package, so whatever it composes is
also composed by the migrator.

```csharp
AcmeComposition.Compose(tellma); // what both hosts call
```

## The `acme` feature

`AcmeFeature` is the feature the client app's `acmeFeature` names. It requires GL and contributes:

| Folder | What |
|---|---|
| `Entities/` | `Currency` (cacheable), `Customer` (activatable, with `Contacts`), `SalesInvoice` (assignable, with `Lines` and `Attachments`, and the child query surface `acme.SalesInvoiceLine`), and `MyCenter`, which adds `ManagerId` → `core.User` to `gl.Center`. Their annotations alone produce the `acme` tables. |
| `Services/` | `CustomerService` with the `set-credit-limit` action (`SetCreditLimitArguments`), refusing a negative limit on a save and on the action, and asking the caller to confirm `Acme.Customers.HighCreditLimit` (`AcmeConfirmations`) when a save sets a limit above 10,000,000 on a new customer or changes one to it, or the action sets one, so an import that does pauses until its requester confirms; the sample data stays well below it; `SalesInvoiceService` with the `close` action, the `assign` action (`AssignInvoiceArguments`), which hands the invoices to a user in one assignments call and emails the assignee once: one invoice through `acme.invoice.assigned`, several through the summary `acme.invoices.assigned`, and the `post` action, which posts them and completes their assignments; and `RelatedDocumentsContributor`, the invoices' `related-documents` details extra: the requested invoices' customers' other invoices the caller may read, latest first, at most 10; and `AcmeReports`, routed under `acme-reports`, whose `credit-exposure` action is the `acme-credit-exposure` coded report (`CreditExposureArguments`) under its own securable `acme.CreditExposureReport` × `Read`: per customer with open invoices posted on or before the date (today when omitted; a draft, unposted invoice counts for nothing) the credit limit, the open amount, the headroom and whether the customer is over the limit, least headroom first; with the optional `MinimumUtilizationPercent`, only the customers with a positive limit whose open amount is at least that share of it, one exactly at the share included; run as a document under the viewer's own grants on the invoices and customers. |
| `Reports/` | `AcmeReportSeeds.SalesByCenter`, the standard report `acme.sales-by-center`: sales by center (a collapsed tree with the centers' codes) and quarter for a year, the sales amount and the line count, with row and column totals, over `acme.SalesInvoiceLine`. Its document is the embedded `sales-by-center.json` (logical name `Tellma.Distro.Acme.Reports.sales-by-center.json`). The platform's step `core.report-seeds/acme.sales-by-center` keeps it in every tenant with no owner, rewrites it when the seed's version is raised, and publishes it at `View` to the role `Sales` when it first inserts it; a tenant without that role (any outside Development) gets it unpublished, with a warning. |
| `AcmeNotifications.cs` | Two channel-only notification types (no inbox row; the assignments tray shows the assignments) in the `sales` category, each of which an assignee can switch off: `acme.invoice.assigned`, for one invoice, with its number and a link to it, and `acme.invoices.assigned`, one summary for several assigned at once, with their count, who assigned them, the comment and a link to the assignments page. |
| `AcmeSettings.cs` | The five setting keys: `acme.invoicing.prefix`, `acme.invoicing.padding` (1 to 12), `acme.sales.defaultCurrencyId`, `acme.sales.allowedCustomerTypes` and the secret `acme.integration.marminApiKey`. |
| `Development/` | The development tenants' data: `AcmeSampleCenters`, the 40-node center tree that replaces GL's default, and `AcmeSampleDataStep` (`acme.sample-data`, after GL's step), which writes `AcmeSampleData`'s rows and the end-to-end principals of `AcmeDevelopmentPrincipals`. |
| `Resources/` | `Strings.resx` and `Strings.ar.resx`: the labels of every entity, member, action, enum value and setting, the validation messages, and the confirmations' messages, each under its key with its dots written `_` (`Acme_Customers_HighCreditLimit`), as every code's message is. |

## Development data

In Development only, `migrate` writes into each seed tenant, through the stacks as the system:

- Acme's center tree, four of whose centers end inactive;
- two currencies, and 60 customers of all three types in both currencies, 10 of them with a drawn
  picture (`SamplePortraits`), some with contacts and four inactive;
- the roles `Sales`, `CenterReaders` (a read of the sales centers alone), `CustomerEditors`
  (the customers' read and save, with the currencies' read), `UserReaders` (the users' read and no
  role's, so a user's page shows its members no Access tab) and `Auditors` (the customers' read and
  save, which the browser suite grants for a time);
- the end-to-end principals: `sales@localhost` (`Sales`), `centers@localhost` (`CenterReaders`),
  `editor@localhost` (`CustomerEditors`), the two pin keepers `pins-en@localhost` and
  `pins-ar@localhost` (`Sales`), whose stored pins the browser suite's pin flows alone write,
  `admin-ar@localhost` (`Administrator`), the Arabic browser suite's administrator,
  `tabs@localhost` (`Sales`), whom the browser suite's flows over several tabs alone sign in as,
  the two session testers `session-en@localhost` and `session-ar@localhost` (`Administrator`),
  whom the browser suite's step-up and sign-out flows alone sign in, so a sign-out that ends
  their sessions everywhere ends no other flow's, the two stewards `steward-en@localhost` and
  `steward-ar@localhost` (`Administrator`), whom the administration pages' flows alone sign in and
  step up with a passkey, the two auditors `auditor-en@localhost` and `auditor-ar@localhost`
  (`UserReaders`), whose own preferences the browser suite's flows change, the two expiring
  auditors `expiring-en@localhost` and `expiring-ar@localhost` (`UserReaders`), whose user record
  only the browser suite's nightly expiry flow edits, the access tester `access@localhost`
  (`Sales`), whose memberships only the browser suite's flows over several tabs change, the two
  elsewhere testers `elsewhere-en@localhost` and `elsewhere-ar@localhost` (`Sales`), whom only the
  browser suite's flow that signs out in another browser signs in, so the email codes its sign-ins
  ask for leave the session testers' alone, in tenant 2 only `sandbox@localhost` (`Sales`), and the service account "Acme Integration"
  (`Sales`, no credentials until a test issues them); a tenant provisioned as 9, the browser
  suite's state tests' tenant, holds the state tester `state@localhost` (`Administrator`) as its
  only individual instead, so no other principal's sign-in lists it, and a tenant provisioned as
  10, the languages tests' tenant, likewise holds the languages tester `languages@localhost`
  (`Administrator`) alone, and one provisioned as 11, its Arabic counterpart, holds
  `languages-ar@localhost` alone; tenants provisioned as 12 and 13, the imports tests' tenants,
  hold `imports@localhost` and `imports-ar@localhost` (`Administrator`) alone in the same way, and
  tenants provisioned as 14 and 15, the jobs tests' tenants, hold `jobs@localhost` and
  `jobs-ar@localhost` (`Administrator`) alone;
- two users for the administration pages: `new-user@example.com`, neither invited nor joined, a
  member of `Sales` from a month after the run and of `CustomerEditors` for the month before it,
  whose window ends 90 s after the run (a save refuses one that has ended); and
  `invited-user@example.com`, bound to a subject the identity server does not seed, so it stays
  invited;
- 20 sales invoices over the invoiced sales centers, the six oldest closed, and the three newest
  assigned to the administrator the tenant was provisioned with;
- one outgoing email, "Your Acme statement" to `accounts@example.com`, queued through the outbox
  with an HTML body that shows an inline image by `cid:`, so the outgoing emails' pages show a real
  email's body and attachment; it is due a year after the run, so it waits pending and no host
  sends it unasked.

Provisioning runs in the migrator, where no identity server is reachable, so the individuals are not
invited: each is bound to the fixed subject the web host's in-proc identity server seeds for its
address (`TellmaIdentity:Seed:DevUsers` in `appsettings.Development.json`), through the platform's
`IDevelopmentSubjects`, and the step records their catalog membership hints. Each then signs in
with the email code the web host's console prints. Rows the tenant already holds are kept, so a
re-run never duplicates them.
