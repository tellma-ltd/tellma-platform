# PC-FB61: PC-F371 to PC-F377, credit review, budgets of deferred downloads, and small server fixes

GitHub issues #66, #137, #109, #60, #55 and #56. Diff base `eba495f64`.

## Item 1, PC-F371 (#66): the Credit review page counted customers and ignored its threshold

### What was wrong

Run review read `customers/query` and showed how many active customers have a credit limit. The threshold the user chose
changed nothing, no customer was listed, and the page needed no grant beyond the customers' own.

### The fix

- **The report.** `CreditExposureArguments` takes an optional `MinimumUtilizationPercent`. Given, the run adds the
  `having` the owner's answer states: a positive credit limit, and the open amount × 100 at least the limit × the
  percentage. Omitted, the document that runs is the one that ran before.
- **The page** calls the report's own action with the user's threshold and lists customer, credit limit, outstanding
  amount, utilization and headroom in a read-only grid, in the report's order. A row opens its customer when the user may.
  The date is the report's own default, today. The thresholds, the preference, the page context, the shortcut, the
  telemetry event, the abort on leaving and the error dialog are as they were.
- **Access.** The page declares `acme.CreditExposureReport × Read`, so a user without it meets the refusal in the page's
  place and finds no launcher entry. The sample `Sales` role gains the grant, or its users would lose the page.

### Two choices worth a look

- **Two report documents, not one with an optional parameter.** An omitted parameter folds only the comparison that names
  it. The positive-limit half would stay and drop customers from a run without a share, and a group predicate narrows
  drilling even when folded.
- **The page doesn't use `tm-report-cell`.** Importing `@tellma/core/reports` for five values downloaded that entry point
  and the details kit: 191 KB for the page, and `detailsRoute` read 212.96 KB against 94.5. With the services every list
  writes its cells by, the page's closure is 88.96 KB and `detailsRoute` is 86.11.

### Tests

- `SampleDataTests` (SQL Server): the customers from a share of their limit, one exactly at 100% included, one without a
  limit left out, and every customer when the parameter is omitted. Seen failing with the share left out of the `having`.
- `credit-review-page.spec.ts`, 16 tests: seven shares at and beside a threshold, the call with the threshold, the rows, the share rounded down, the link or plain
  name, a changed threshold beside older rows, the abort, the failure, and names when the metadata can't load.
- `credit-review.spec.ts` (browser): a customer at 100% and one at 80% over the real server, the row that opens a customer,
  and the refusal without the grant. It invoices in the sandbox, where no other flow reads invoices or exposure. The support specs now fake the report's route.

## Item 2, PC-F372 (#137, 70.7): deferred downloads had no hard limit

### What was wrong

A chunk loaded by `import()` got a ceiling only if someone wrote one. `tm-date-popup` and `tm-image-edit-pane` had none:
their code hid in the figures of `./date-picker` and `./image`. The app build printed a closure only for chunks no budget
covered, and nothing limited what opening a grid, the studio, a chart or the dashboard editor downloads.

### The fix

- **Own code.** `size:check` reads each entry point's `import()` calls (`client/tools/lazy-chunks.mjs`) and fails for a
  chunk without a ceiling in `lazyChunkBudgetsInKb`. It also fails for a ceiling on a chunk the entry point loads at once,
  whose code would then be missing from the entry point's own figure.
- **Closures.** The app build prints a line, without a level, for every deferred chunk's static closure beyond the initial
  set, whether or not a budget covers it, by the module it starts at. In an app built on the published packages that
  module's name carries the package build's hash.
- **Four interactions** have an error level, checked in every app build:

| Budget | From | Loads | Acme, KB | Fixture, KB | Level, KB |
|---|---|---|---|---|---|
| `editableGrid` | the details route | the child grid, its editors, `grid-editing` and the grid's on-demand parts | 164.89 | 165.14 | 165.5 |
| `reportStudio` | the reports route | the studio, its definition, preview and checks, and the details host | 105.73 | 105.95 | 106 |
| `firstChart` | a report without a chart | the chart renderer and the engine | 208.89 | 208.91 | 209 |
| `dashboardEditor` | the dashboard page | the editor | 18.76 | 18.78 | 19 |

The figures are those of the tree merged with `platform-core`; the levels came out the same as before the merge.

- **What grew.** Each level carries the weights of its files when it was set. A failure names the interaction and each file
  that grew, with its size and growth, and marks a file that was not there. The names carry no hash and are the same over the
  published packages and their sources, such as `tellma-core/details/tm-child-grid-view`.
- **What the figure can miss.** A build that lost only some of an interaction's chunks fails as unmeasurable rather than
  reading low, and so does one whose files `import()` a platform chunk that the interaction lists neither as loaded nor as
  waiting for a later action.

### Tests

- `lazy-chunks.spec.mts`, 3 tests. `size:check` was seen failing for `tm-date-popup` and `tm-image-edit-pane` before they
  had ceilings.
- `budgets.spec.ts`, 5 new tests: each interaction's files from its starting state, a renamed chunk, an unlisted one, the
  message naming what grew over both forms of the packages, and each baseline's sum against its level. `stats.spec.ts`, 3
  tests: the names over both forms, and a published entry point's own modules. The expectations of the per-chunk lines changed with the
  ruling: every chunk has one now.
- `build.fixture.spec.ts`: a real build prints the four lines and the deferred chunks' own.

## Item 3, PC-F373 (#137, 70.3, 70.5, 70.6): tooling and texts disagreed with the approved ceilings

- The primary's cap is 58 KB in `bundle-caps.mjs`, with no override left in the package. Where the shares are listed, the
  text says they are planning estimates that sum to 57.50 KB and that 0.50 is unassigned.
- The engine's 200 KB is written as approved, no longer as a deviation awaiting a ruling.
- `./sharing` goes from 5 KB to 2.2 (measured 2.11). Its note gives the totals: 10.5 KB with the dialog, 11.5 with the
  picker.

`bundle-caps.spec.mts` pins the cap and the sum.

## Item 4, PC-F374 (#109): a test that ended with focus in a picker could fail the run

### What was wrong

Removing a focused element makes Chromium fire `focusout`. A picker acts on it, and during the TestBed's reset its injector
is already gone, so NG0205 was thrown outside any test and the run failed with every test passing. One spec had a local
workaround.

### The fix

A setup file of the shared Vitest preset (`src/vitest/release-focus.ts` in `@tellma/core-tools`) blurs the focused element
after each test and gives what that starts five tasks to land, before the TestBed's reset. Every project on the preset gets
it, the distributions' included, and a test that leaves no focus waits for nothing.

A spec's own `afterEach` runs before the shared one, so a spec that resets the TestBed itself gets there first. The seven
picker and editor specs that did so no longer reset (Angular does, after every test), and `tm-share-dialog.spec.ts` lost
its workaround. Two specs restore the viewport in the clean-up that `beforeEach` returns, which runs last.

### Tests

`tm-unit-runner.spec.ts` in `@tellma/core`, and its copy in the Acme client: one test ends with focus in a field that reads
its injector as focus leaves it, and the next expects that read to have succeeded, once. Seen failing without the setup file.

## Item 5, PC-F375 (#60): `client/sync`'s settings had an empty schema

The settings are served as bytes serialized once (`PreSerializedJson<T>`), and the schema exporter cannot see through the
converter. The document's own JSON options now put one resolver ahead of the host's, which describes such a member as its
`T`, with its name, attributes and nullability kept. The HTTP options are untouched, so the wire is too. The startup check
of schema depth reads the same options and so measures the settings as well.

`WebOpenApiTests` holds the settings' component to the members the wire carries, its null, its place among the required
members, and the absence of the wrapper's own
component. Seen failing with the host's contracts. The existing test of the document's options now expects the one resolver
added in front, by name, and the host's resolvers after it as before. `web.json` and its fingerprint are regenerated.

## Item 6, PC-F376 (#55): a child row that a hook adds could share a sent row's path

An added row took its position in the collection, which can be the index of a row the caller sent, so its error landed on
that row. It now takes an index past every row the caller sent in that collection, dropped ones included. The client places
an error at an index it doesn't hold on the deepest node it can reach, and an import falls back the same way, so the error
shows at the owner.

`SaveOperationTests`: a hook drops a line, adds one between two kept lines and one after them, and does the same to a kept
line's sub-lines. The test reads each row's path and the paths of three errors. Seen failing with the position rule.

## Item 7, PC-F377 (#56): the centers tree's root read

**Measured, and left as it is.** The two forms cost the same: SQL Server picks the same plan and does the same reads.

The read ran through the centers' own service, 210 times in each form, the two interleaved over the same data in a SQL
Server 2022 container (the first 10 left out of the call times). The large tree has 52,428 rows in four levels, with
inactive leaves, inactive parents over active rows and two wholly inactive branches.

| Read | Form | Rows | Reads | Statement, average / least | Call, median |
|---|---|---|---|---|---|
| Sample, 8 rows, roots | with the OR | 1 | 18 | 0.066 / 0.037 ms | 48.36 ms |
| | `ActiveSubtreeCount > 0` alone | 1 | 18 | 0.071 / 0.041 ms | 48.58 ms |
| 52,428 rows, roots | with the OR | 19 | 65 | 0.281 / 0.160 ms | 49.09 ms |
| | alone | 19 | 65 | 0.264 / 0.163 ms | 48.99 ms |
| 52,428 rows, roots and three open parents | with the OR | 60 | 191 | 0.792 / 0.183 ms | 55.65 ms |
| | alone | 60 | 191 | 0.607 / 0.183 ms | 56.21 ms |

On the large tree both forms seek `IX_Centers_ParentId` and look the rows up; the conjunct is only a filter on them, so an
OR costs no index. The statement is under 1% of the call. Nothing here suggests that the issue's 244 ms against 98 came from this
condition. No active row had a zero count, so the forms do return the same rows. The measuring code is not committed.

## Deviations

1. **Two documents behind one report** (item 1), for the folding reason above.
2. **Development tenants that exist keep their `Sales` role.** The sample step's version is unchanged, so the new grant
   reaches new tenants only. Give the grant by hand, or provision again.
3. **Utilization is worked out on the page**, rounded down to a tenth of a percent, so a customer just under the limit never
   reads as at it.
4. **Interactions start from the platform's own pages.** A distribution's layouts on them are left out, or one that loads a
   part itself would hide the interaction's growth. Language files are not counted.
5. **`reportStudio` counts the checks**, which load when the page is idle and not at a click.
6. **Names chosen:** `editableGrid`, `reportStudio`, `firstChart`, `dashboardEditor`, and `baseline` for the weights.
7. **A shared chunk may have a ceiling though nothing loads it with `import()`.** Two did already
   (`tm-report-output-strings`, `tm-tenant-names`). Only a chunk loaded at once may not.
8. **A row the hook replaces with a new instance counts as added** (item 6): it takes a new index, not the old row's.
9. **An app on the published packages would not pass today.** No distribution builds that way yet, and every one under
   `distributions/` reads the sources. A trial build of the fixture on `client/dist` measured `firstChart` at 209.30 of 209 and
   `dashboardEditor` at 19.07 of 19. Both levels are set from Acme's and the fixture's builds, as asked; 209.5 and 19.5 would
   cover all three. The same trial put `echartsEngine` at 390.77 of 200 and `initialJs` over its warning at 256.74. There the
   engine's file imports the chart entry point's own code, which shares a file with the report page's, so the older
   `echartsEngine` figure counts code the page already has. That budget is outside this batch, and I left it alone.

## Spec sentences to change

- **0024 §12, Interactions:** add the four budget names and levels, that a distribution's layouts and the language files are
  left out, and that a level is recorded with its files' weights.
- **0024 §12, Measuring:** add that a ceiling may not name a chunk the entry point loads at once.
- **0015 §6 (validation paths):** add "A row a preprocessing hook adds takes an index past every row the payload sent in that
  collection, so its errors never carry a sent row's path."
- **0016 §12.1:** add that a member served as bytes serialized beforehand is described as the type its bytes hold.
- **0018 (sample roles):** the sample `Sales` role holds `acme.CreditExposureReport × Read`.

## Sizes, KB gzip

No limit went up. "Before" and "PC-FB61" are the batch alone; "Merged" is the tree joined with `platform-core` at `3558c68f6`.

| `size:check` | Before | PC-FB61 | Merged |
|---|---|---|---|
| `@tellma/core` | 57.90 of 58 | the same | 57.82 |
| `@tellma/core/details` | 30.45 of 30.5 | the same | 30.49 |
| `@tellma/core/search` | 32.09 of 32.5 | the same | 32.03 |
| `tm-details-save` | 6.98 of 7 | the same | 6.98 |
| `@tellma/core-ui/grid-engine` | 15.01 of 15.04 | the same | 15.01 |
| `@tellma/locale-ar/details-strings` | 2.00 of 2 | the same | 2.00 |
| `@tellma/core/sharing` | 2.11 of 5 | 2.11 of 2.2 | 2.11 |
| `@tellma/core-ui/date-picker` | 9.87 of 12.84, the popup's code included | 5.08 of 5.1 | 5.08 |
| `tm-date-popup` | no ceiling | 5.48 of 5.5 | 5.48 |
| `@tellma/core-ui/image` | 9.29 of 9.34, the pane's code included | 7.06 of 7.1 | 7.09 |
| `tm-image-edit-pane` | no ceiling | 2.86 of 2.9 | 2.86 |

| Acme Release build | PC-FB61 | Merged | Limit |
|---|---|---|---|
| `initialJs` | 243.86 | 243.85 | warns at 244 |
| `searchRoute` | 121.83 | 121.77 | 122 |
| `detailsRoute` | 86.10 | 86.22 | 94.5 |
| `echartsEngine` | 199.83 | 199.83 | 200 |
| `corePrimaryFirstFrame` | 56.33 | 56.44 | 56.5 |

The four interactions are in item 2's table. The fixture's build of the merged tree reads `searchRoute` at 120.89 of 121 and
`corePrimaryFirstFrame` at 55.78 of 56.

## Checks

On the tree merged with `platform-core` at `3558c68f6`, on Windows, unless the line says otherwise. The client's
`build` and `size:check` ran before the interactions' new baselines went into `budgets.ts`, which neither reads; `lint:test` and
the publish ran after.

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, changed files | clean |
| `Tellma.Core.Tests` | 8,011 passed, 2 skipped (Unix file modes; the pinned ICU release) |
| `Tellma.Core.AspNetCore.Tests` | 1,221 passed |
| `Tellma.Core.Abstractions.Tests` | 1,093 passed |
| `Tellma.Distro.Acme.Web.Tests` | 81 passed, before and after regenerating the snapshots, which did not change |
| Client `build`, `size:check`, `api:check`, `lint`, `typecheck`, `typecheck:emitted` | pass |
| `lint:test`, the fixture's Release build included | 636 passed |
| `@tellma/core` unit tests in full | 5,422 passed, 4 failed on time limits; see below. No NG0205 |
| Acme client lint, unit tests | clean; 55 passed |
| Acme Release publish with its budgets | 0 errors, 0 warnings |
| Acme E2E typecheck, lint, host tests | pass |
| `credit-review` and `report-journeys` together, three times, `chromium` and `chromium-ar`, on a container | 63 passed, 3 skipped (one Arabic-only flow in English) |
| On the first round's tree only: `SavePersistTests`, `SavePipelineTests`, `CenterTests`; Acme `SampleDataTests` | 30 and 21 passed |
| On the first round's tree only: the other browser specs below | 82 passed, 4 skipped, `credit-review` included |

The four failures were waits that ran out (`tm-email-body`, `tm-attention-panels`, `tm-report-page`, `tm-pinned-bar`) while the
machine was at full load with other work. The four files run together, still at full load, had 154 passed and 2 failed: two
other tests of `tm-attention-panels` and `tm-pinned-bar`. Each of those two files then passed run alone (42 and 52). No test
failed twice.

The other browser specs are `report-rtl-widths`, `support*`, `telemetry`, `hub-hang`, `keyboard-shell`, `keyboard-support`,
`launcher`, `multi-tab` and `prefs-apply`.

**Not run:** on the merged tree, the integration tests and the browser specs other than the two; at any point, the rest of the
solution's tests, the other client projects' unit tests, Firefox and WebKit, the nightly and performance tiers, and anything on
Linux.

## What to examine hardest

1. `budgets.ts`: the four interactions' starting states and their `later` lists, and `tmPackageFileNames` in `stats.ts`, which
   works a chunk's name out from the module graph where the build gives the chunk no entry point.
2. `release-focus.ts`: it runs in every distribution's unit tests. The order of hooks it relies on is Vitest's (last
   registered first) and the Angular builder's (its own setup first).
3. `SchemaJson.PreSerializedMembers`: it serves the document only. `WebOpenApiTests` holds the HTTP options apart.
4. `SaveRun.Descend`: the count of sent rows comes from the first walk, dropped rows included.

## Review 1

### Findings

Read against `git diff eba495f64 494be041f`, by reading only (D-424). No CI run covers the branch yet: run 51405890833 was skipped. Counts: 0 blocking, 2 major, 3 minor.

**R1-1 (major): the new browser flow breaks an assumption of `report-journeys`, which will fail at random in CI.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/credit-review.spec.ts:123-160`, against `specs/report-journeys.spec.ts:278-306`.
`report-journeys` counts the customers with open posted invoices before and after it opens the credit exposure report, and expects `before <= shown <= after`. Its comment gives the reason: "Another flow may post an invoice meanwhile, and none unposts one". The new flow posts two open invoices for two customers with no other exposure (it expects the full one to have nothing outstanding beside its own invoice), then deletes them in its `finally`.
*Failure:* both specs run on tenant 1 with `fullyParallel`, in both languages. If `before` is read while the two invoices exist and the report runs after they are deleted, `shown` is `before - 2` and line 305 fails. If the report runs while they exist and `after` is read once they are gone, line 306 fails. `failOnFlakyTests` is on in CI, so a pass on retry still fails the run. `report-journeys` is among the specs the notes list as not run.
*Fix:* keep the flow's invoices out of that count. Either run the flow in a tenant whose exposure no other spec counts, or have `exposedCustomers` and the shown rows leave out the flow's four customers. Correct the comment in `report-journeys` either way.

**R1-2 (major): a customer exactly at the threshold can read as under it.**
`distributions/acme/src/Tellma.Distro.Acme.Client/src/app/credit/credit-review-page.ts:434`.
The share is `Math.floor((toNumber(outstanding) * 1000) / toNumber(limit)) / 1000`. The product and the quotient are rounded in binary, and `floor` turns an error of one unit in the last place into a whole tenth of a percent.
*Failure:* evaluating the expression in Node, limit 1048.63 with 1048.63 outstanding gives 0.999, so the row reads 99.9% in the list of customers at "100% or more". Limit 1.10 with 0.99 gives 89.9% in the 90% list, and so does the whole limit 143 with 128.70. Over limits with cents up to 20,000, 12.5% of the customers exactly at their limit read 99.9%. The server compares exactly, so the page contradicts the list it shows. Issue #66 asks that a customer exactly at the limit qualify at 100%.
*Why no test fails:* the unit test's exact case is 2000 of 2000, and the browser flow's limits are the sample's round amounts. Both come out exact.
*Fix:* divide exactly. Scale both decimal texts to whole units as `BigInt`, take `outstanding * 1000n / limit`, and convert only the quotient. Add 1048.63 of 1048.63 and 128.70 of 143 to the unit test.

**R1-3 (minor): for an app built on the published packages, "what grew" names every file as new, by a hashed name.**
`client/projects/core/tellma-core-tools/src/checks/budgets.ts:855-861` and `:878-887`.
The baselines are keyed by workspace sources (`tellma-core/details/src/tm-child-grid-view.ts`). `fileName` returns a built package's module as `@tellma/core/fesm2022/tellma-core-details-tm-child-grid-view-DVbGRaZ-.mjs`, which the new test in `budgets.spec.ts` itself expects. No Tellma name can match a baseline key, and the name carries the library build's hash.
*Failure:* a distribution outside this workspace goes over `editableGrid`. The message lists each Tellma file of half a KB or more as "(new)", so it doesn't say what grew. The TSDoc ("outlives the content hash") and the notes ("never by a hashed file name") are wrong for that build. The message test uses only the baseline's own names, so it can't see this.
*Fix:* reduce both forms to one key, such as package, entry point and chunk module with the hash dropped, and key the baselines by it. Failing that, when no Tellma file matches the baseline, list the largest files and make no claim of growth. Test the message over the built-package pieces.

**R1-4 (minor): code moved behind a new `import()` leaves an interaction's figure without a word.**
`client/projects/core/tellma-core-tools/src/checks/budgets.ts:122-159` and `:804-822`.
An interaction is the static closure of a list of chunks written by hand. `unmeasurable` covers a listed chunk that goes missing, not one that should be listed.
*Failure:* someone wraps part of `tm-studio-definition` in a nested `@defer (on immediate)`, as `tm-report-studio.ts` already does for its panes. It still downloads when the studio opens, but `reportStudio` goes down. The new chunk gets a ceiling on its own code and a `lazy:` line with no level, so the approved limit on the interaction no longer holds and nothing says so.
*Fix:* have each interaction also name the chunks its parts load only on a later action (for the studio, `tm-studio-item-editor`). Report `budget-unmeasurable` for any Tellma chunk its `opens` files import dynamically that is in neither list and not already loaded. Cover it in `budgets.spec.ts`.

**R1-5 (minor): the client's own description of the report leaves out the new parameter.**
`distributions/acme/src/Tellma.Distro.Acme.Client/src/app/reports/credit-exposure.report.ts:9-13`.
The TSDoc lists what the server declares as "the required `AsOf` date with its default and the optional `Customer`". The report now also declares `MinimumUtilizationPercent`, and its page shows a third field for it.
*Fix:* name the parameter there.

**Checked, no finding**

- *PC-F371:* the two documents share the filter, columns and order, so they agree on every customer both can return. More than 10,000 rows are refused, never cut short. The page's grant hides both the route and the launcher entry. A link in a row keeps its own click and doesn't also activate the row. Specs 0018 and 0033 §11 already describe the parameter.
- *PC-F373:* every ceiling stated in the tooling and READMEs is the approved one. The other changed ceilings went down or are new.
- *PC-F374:* the hook runs before the builder's reset, since the builder's setup files come first in the merged list. The timer is the real one, and blurring a shadow host releases the focus inside it. Many core specs outside the seven still reset the TestBed in their own `afterEach`, so the hook does not protect them; I found none that ends with focus in a picker.
- *PC-F375:* only the document's and the depth check's options change. `client/sync` has the only member of this kind.
- *PC-F376:* added, dropped, reordered and nested rows get the paths the text states. The importer falls back to the longest prefix it can place, and the client to the deepest node it holds.
- *PC-F377:* the comparison is the one the issue asks for and is enough to close it. It does not time the read without the inactive-ancestor condition, so it does not explain the issue's 244 ms against 98.

### Responses

**R1-1: fixed.** The flow now invoices in the sandbox (tenant 2), so `report-journeys` needs no exception; its comment now says
that no flow unposts, closes or deletes an invoice in its tenant. The refusal test stays in tenant 1, where it writes nothing.
The helpers it uses (`call`, `queryRows`, `clientHeader`, `queryIds`, `deleteIds`, `holdUserWrites`) take a tenant, 1 when
omitted. I looked for the same clash in every spec, again after the merge. In the sandbox none reads sales invoices, their
totals or the exposure report. In tenant 1 only `report-journeys` counts open invoices, only `attention-assignments` posts one,
and nothing deletes one. Both files ran together three
times over in English and Arabic: 63 passed.

**R1-2: fixed.** The share is now worked out in `BigInt` over whole units of both amounts and rounded down to a tenth of a
percent. The platform's `TmDecimals` adds, subtracts and compares but neither multiplies nor divides, so the page has a small
function of its own. Seven cases: 1048.63 of 1048.63, 128.70 of 143, 0.99 of 1.10, two at 99,999,999,999,999.9999, and two
negative ones, which also round down. With the old expression four of the seven failed.

**R1-3: fixed.** `tmPackageFileNames` gives one name to both forms: the package, the entry point and the chunk's own module, no
hash. The baselines are keyed by it. `stats.spec.ts` checks it over the pieces of the built packages and over the sources, and
the message test runs over both. With the old names three tests of `budgets.spec.ts` failed. The TSDoc, the README and item 2
are corrected. A trial build of the fixture on the published packages showed more than the finding: a published entry point
with chunks keeps its code in a second module, which the budgets didn't recognize. All four interactions were unmeasurable
there, and `searchRoute` and `detailsRoute` read nothing, the last two since before this batch. They are measured now, with a
test that failed on the old pattern. Deviation 9 has what the trial still reports.

**R1-4: fixed.** Each interaction also states in `later` the chunks that wait for another action. A Tellma chunk its files
`import()` that is neither loaded nor in that list gives `budget-unmeasurable`. The message names the chunk and says to add it
to `opens` when it loads without another action, or to `later` when it waits for one. The test failed with the check switched
off. The lists hold for Acme's build, the fixture's and the trial on the published packages.

**R1-5: fixed.** The TSDoc names the optional `MinimumUtilizationPercent`.

### The merge of `platform-core` at `3558c68f6`

One text conflict, in `tm-report-studio.spec.ts`: PC-FB61 had moved the viewport's restore into the clean-up that `beforeEach`
returns and dropped the spec's own reset, and `platform-core` had added a `beforeAll` that opens the studio once. Both are kept;
the `beforeAll` restores the viewport and resets the TestBed itself, since it runs outside any test. Everything else merged by itself.
The Acme snapshots were regenerated with their tool and did not change. No new deferred chunk lacked a ceiling. The four
levels came out the same; their baselines are new.
