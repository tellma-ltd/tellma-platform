# Tellma.Distro.Acme.Client

Acme's single-page app: the Angular application a distribution writes over the Tellma app framework
(`@tellma/core`). It holds data, not plumbing: its feature, its languages, its manifest, its icons
and one theme delta. Everything else, from the routes to the service worker, the build derives.

| Path | Holds |
|---|---|
| `src/app.config.ts` | `appConfig`: one `provideTellma` call with the emitted metadata, the languages (`tmEnglish()`, the default, then `tmArabic()`) and the features, Acme's last |
| `src/app/acme.feature.ts` | `acmeFeature`, the client side of the server's `acme` feature (`AcmeFeature`): the launcher's Sales section (customers, whose synonyms are `Acme_Customer_Plural_Synonyms`, and sales invoices) and a Financials section standing in for the GL module's; `acme.Customer`'s search page (its columns, the credit limit drawn by its own cell, its tiles, its `credit` filter and its created-by-me switch) and its details page, with its layout and its form's own rules, each loaded on demand; `acme.SalesInvoice`'s search page with its All and Open tabs, and its details page, with its layout and its `close` action as a toolbar button; the credit-review page under Financials; the GL module's centers patched through `overrides`, with the manager among their columns and Acme's own details layout; the Invoicing settings tab's own body through `settingsTabs`; the credit exposure report's launcher placement through `reports`; the sections' icons; and the sales-invoice launcher provider. Each entity keeps its launcher place and its layout here, and the rest in its lazy part |
| `src/app/acme.parts.ts` | The entities' lazy parts, which load with the entity metadata in one chunk rather than with the first frame: the customers' columns, tiles, filters and form rules; the sales invoices' tabs and `close` action; and the centers' columns with the manager |
| `src/app/centers/my-center-details.ts` | `MyCenterDetails`, the centers' details layout under Acme's override, the body of `/{t}/centers/{id}`: one card of the GL module's center fields and Acme's manager, then the collapsed audit card |
| `src/app/centers/my-center-details.spec.ts` | The override's unit test: the merged declaration's columns, order and layout, and the layout's fields with the manager's value over a fake details context |
| `src/app/settings/invoicing-tab.ts` | `InvoicingTab`, the Invoicing settings tab's body: the numbering card of the prefix and padding fields, and the next invoice number they give, which follows the working copy as the user types; `acmeNextInvoiceNumber` builds that number |
| `src/app/settings/invoicing-tab.spec.ts` | The tab's unit test over a fake settings context: the number's rules, the declaration that loads the tab, its card and fields, and the preview in view mode and as an edit changes it |
| `src/app/invoices/acme-invoice-search.ts` | `AcmeInvoiceSearch`, the launcher's Sales invoices bucket: all the first load carries, since the read loads with the first query |
| `src/app/invoices/invoice-search.ts` | The bucket's read: an invoice by its serial number when the query is digits, else the invoices of the customers whose name, in the content language, holds the query; each row opens the invoices' search filtered to it |
| `src/app/invoices/invoice-search.spec.ts` | Unit tests for the bucket: its declaration, the serial-number and customer-name reads in both languages, and the row mapping |
| `src/app/invoices/sales-invoice-details.ts` | The sales invoice details layout, the body of `/{t}/sales-invoices/{id}`: a header card of the serial number, date, customer and the closed and posted flags; a flush card whose Lines and Attachments tabs hold the lines' grid, with its total, and the invoice's files; an aside of the customer's other invoices; and the collapsed audit card |
| `src/app/invoices/related-documents.ts` | `AcmeRelatedDocuments`, the invoice aside's list: the customer's other invoices, each a link to its details page, or a line saying there are none; the page reads its rows as one of the layout's extras |
| `src/app/invoices/sales-invoice-details.spec.ts` | The layout's unit test over a fake details context: its declaration and `close` action, the header's fields, the tabs with the lines' total and the attachment, and the aside's links and its empty state |
| `src/app/credit/credit-review-page.ts` | The credit-review page, `/{t}/credit-review`: its title and the threshold the queue lists customers from, the user's own write-behind preference; a page context of its own (kind `custom`, with the threshold and the last run's count) and one primary page action, Run review (`acme.credit-review.run`, `Mod+Shift+A`), which the toolbar button invokes through the dispatcher, runs the credit exposure report through the report's own action with the threshold as its `MinimumUtilizationPercent`, records `acme.credit-exposure.run`, and shows a failed run through the platform's error dialog with Report this problem, while a run the user leaves the page during is aborted and shows nothing. The queue is the report's rows in a read-only grid, least headroom first: each customer with its credit limit, outstanding amount, utilization (worked out on the page, rounded down to a tenth of a percent) and headroom, a row opening its customer. The page needs the report's own grant, `acme.CreditExposureReport` × `Read`, so a user without it meets the refusal in its place: it is the example of a page that reuses a report and its permission checks |
| `src/app/credit/credit-review-page.spec.ts` | The page's unit test: its context and its one primary action with the shortcut, a run's report call with the threshold, its rows, count and `acme.credit-exposure.run` event, a row's customer opened or, for a user who may not, only named, the threshold a run listed kept beside its rows, the dispatcher's busy state while the read runs, a run aborted by leaving the page with no error dialog, and a failed run shown through the error dialog for an action and named in the context |
| `src/app/customers/customer-details.ts` | The customer details layout, the body of `/{t}/customers/{id}`: one card of the name (a field per tenant language), code, type, currency, credit limit and picture in the platform's layout kit, then the contacts grid, the Sales card and the collapsed audit card; the Sales card shows only to a user who may read its root, the invoice lines (`TmPermissions.can`), so no other user meets its refusal on every customer, and is a report host in card mode over `customerSales`, its `Customer` bound to the page's id, which the address gives at once, so its one run is bound from the first; the host loads apart from the layout, in an immediate deferred block whose placeholder is the card's skeleton, and in create mode it reads "Available after saving"; each field labels, formats and edits its value from the descriptors, and the host owns the record's lifecycle, modes, header and errors |
| `src/app/customers/customer-details.spec.ts` | The layout's unit test over a fake details context: its fields, picture included, and collapsed audit card in view mode, a touched empty field's message once in edit mode, the corporate credit-limit rule, and the Sales card: its title, its binding to the record, and its create-mode state |
| `src/app/customers/customer-sales.report.ts` | `customerSales`, the Sales card's inline report: a summary of one customer's invoice lines by month, the latest twelve first, with a required `Customer` the layout binds; it ships with the app, so it needs no stored report, grant or share, and the server checks it on every run |
| `src/app/reports/credit-exposure.report.ts` | `creditExposureReport`, the credit exposure report's launcher placement in the Sales section; the server declares the report itself, its parameters and its route, from which its page, parameter bar and Export derive |
| `src/app/customers/credit-cell.ts` | `CreditCell`, the customers' credit-limit cell: the limit as the grid formats it, at the cell's physical right in both directions as the grid aligns numbers, beside a bar of its share of a full million; the search page loads it with the column, in a chunk of its own |
| `src/app/customers/credit-cell.spec.ts` | The cell's unit test, rendered as the search page renders a declared cell: its text, the bar's share and name, an empty bar without credit and a full one past the full limit, and the declaration that loads it |
| `src/app/customers/customer-rules.ts` | The customer form's own rules, which the page applies after the platform's: a corporate customer needs a credit limit; it loads with the layout, so Signal Forms stays out of the first load |
| `src/main.ts` | The entry point: `bootstrapTellma(appConfig)`, which starts the framework's root component in `<tm-app>` |
| `src/index.html` | `<base href="/">`, the manifest, the colour-scheme meta and `tm-boot.js` as the first script |
| `src/styles.css` | The platform's stylesheets and Arabic's fonts, by import, then Acme's one theme delta, `--color-primary` in `@layer tm.theme` |
| `public/` | `manifest.webmanifest`, the favicon and the three PNG icons (192, 512, maskable 512) |
| `generated/` | Gitignored: the client metadata, string packs and loaders module the Migrator emits, and `tellma-entities.d.ts`, the typed entity model every `tsconfig` includes so rows and paths type-check by entity name |
| `vitest-base.config.mjs` | The unit runner's configuration, which the test target names: `@tellma/core-tools`' Vitest preset, whose watchdog ends a run that stops making progress and reports what was pending |
| `Tellma.Distro.Acme.Client.esproj` | The MSBuild project the web project references, so `dotnet publish` builds the app into its `wwwroot` |

Acme ships no brand files of its own, so the build copies the platform's defaults from
`@tellma/core`'s `brand/`. A file of the same name in `public/brand/` would replace one.

## Commands

The project is a member of the repository's pnpm workspace: `pnpm install` at the repository root
installs it. From this folder:

```bash
pnpm start            # tellma-client serve: the dev server, with the server's paths proxied to the web host
pnpm run build        # tellma-client build: emit, checks, ng build, the worker and the output checks
pnpm test             # the unit tests; run a build (or tellma-client emit) first, which writes generated/
pnpm run lint         # ESLint and stylelint with the distribution presets
```

`build` and `serve` run the Migrator's `emit-client-assets` first, so they need the .NET SDK. In the
platform's repository they also write the platform's generated assets (the token stylesheets and the
boot script template), and `tsconfig.json` maps every `@tellma` package to its sources in `client/`;
a distribution in a repository of its own installs the packages instead. `package.json` therefore
names no `@tellma` package but every package their sources import (Angular's, `@jsverse/transloco`,
`lucide`, `@internationalized/date`), as their installed peers and dependencies would be.

## Through MSBuild

The esproj runs `pnpm run build:esproj` (`tellma-client build --no-dotnet-build`, with the build's
configuration) and publishes `dist/acme/browser`. Its reference to the Migrator, without the
assembly, makes MSBuild build the Migrator first, which the emit then runs without building it again.

- `dotnet publish distributions/acme/src/Tellma.Distro.Acme.Web` builds the app and copies its output
  into the web host's `wwwroot`.
- `dotnet build` of the solution does not run the app's build, so it needs no Node; pass
  `-p:ShouldRunBuildScript=true` to build the app with it.
- The esproj runs no install: the repository's `pnpm install` has installed the packages.

## Budgets

`package.json`'s `tellma.budgets` moves the platform's size lines for this app, each with a note of
what moved it and the measures before and after. The initial JavaScript's warn line follows the
app's measure; the search route's line counts the credit-limit cell's chunk and the details
route's line counts the sales invoice and center layouts' chunks, since a route's measure includes
every distribution layout that its page loads. The Invoicing settings tab's body is not a details
layout: it loads with the settings page, so its chunk is measured on a lazy line of its own. The details route's line also counts the customer layout's Sales card, which keeps the reports' entry point out of the route by loading its report host in a deferred block; its level of 92.5 KB is interim, under review.

## Icons

`public/icons/favicon.svg` is the source of the icons: an ink tile with a white "A". The two square
PNGs are it rendered at their sizes; the maskable one is the same letter at 62% on a full-bleed tile,
inside the safe zone a mask may crop to.
