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
- `credit-review-page.spec.ts`, 9 tests: the call with the threshold, the rows, the share rounded down, the link or plain
  name, a changed threshold beside older rows, the abort, the failure, and names when the metadata can't load.
- `credit-review.spec.ts` (browser): a customer at 100% and one at 80% over the real server, the row that opens a customer,
  and the refusal without the grant. The support specs now fake the report's route.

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
  set, whether or not a budget covers it. Each is named by module, never by a hashed file name.
- **Four interactions** have an error level, checked in every app build:

| Budget | From | Loads | Acme, KB | Fixture, KB | Level, KB |
|---|---|---|---|---|---|
| `editableGrid` | the details route | the child grid, its editors, `grid-editing` and the grid's on-demand parts | 164.82 | 165.05 | 165.5 |
| `reportStudio` | the reports route | the studio, its definition, preview and checks, and the details host | 105.48 | 105.68 | 106 |
| `firstChart` | a report without a chart | the chart renderer and the engine | 208.86 | 208.88 | 209 |
| `dashboardEditor` | the dashboard page | the editor | 18.78 | 18.79 | 19 |

- **What grew.** Each level carries the weights of its files when it was set. A failure names the interaction and each file
  that grew, with its size and growth, and marks a file that was not there. A build that lost only some of an interaction's
  chunks fails as unmeasurable rather than reading low.

### Tests

- `lazy-chunks.spec.mts`, 3 tests. `size:check` was seen failing for `tm-date-popup` and `tm-image-edit-pane` before they
  had ceilings.
- `budgets.spec.ts`, 4 new tests: each interaction's files from its starting state, a renamed chunk, the message naming the
  files that grew, and each baseline's sum against its level. The expectations of the per-chunk lines changed with the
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

## Spec sentences to change

- **0024 §12, Interactions:** add the four budget names and levels, that a distribution's layouts and the language files are
  left out, and that a level is recorded with its files' weights.
- **0024 §12, Measuring:** add that a ceiling may not name a chunk the entry point loads at once.
- **0015 §6 (validation paths):** add "A row a preprocessing hook adds takes an index past every row the payload sent in that
  collection, so its errors never carry a sent row's path."
- **0016 §12.1:** add that a member served as bytes serialized beforehand is described as the type its bytes hold.
- **0018 (sample roles):** the sample `Sales` role holds `acme.CreditExposureReport × Read`.

## Sizes, KB gzip

No limit went up. `size:check` measures every entry point and chunk at its figure before the batch; the batch changes ceilings,
not platform client code.

| `size:check` | Before | After |
|---|---|---|
| `@tellma/core` | 57.90 of 58 | the same |
| `@tellma/core/details` | 30.45 of 30.5 | the same |
| `@tellma/core/search` | 32.09 of 32.5 | the same |
| `tm-details-save` | 6.98 of 7 | the same |
| `@tellma/core-ui/grid-engine` | 15.01 of 15.04 | the same |
| `@tellma/locale-ar/details-strings` | 2.00 of 2 | the same |
| `@tellma/core/sharing` | 2.11 of 5 | 2.11 of 2.2 |
| `@tellma/core-ui/date-picker` | 9.87 of 12.84, the popup's code included | 5.08 of 5.1 |
| `tm-date-popup` | no ceiling | 5.48 of 5.5 |
| `@tellma/core-ui/image` | 9.29 of 9.34, the pane's code included | 7.06 of 7.1 |
| `tm-image-edit-pane` | no ceiling | 2.86 of 2.9 |

| Acme Release build | After, of its limit |
|---|---|
| `initialJs` | 243.86, warns at 244 |
| `searchRoute` | 121.83 of 122 |
| `detailsRoute` | 86.10 of 94.5 |
| `echartsEngine` | 199.83 of 200 |
| `corePrimaryFirstFrame` | 56.33 of 56.5 |
| the four interactions | in item 2's table; built again with a difference of at most 0.01 |

The fixture build reads `searchRoute` at 120.96 of 121. No Acme build was measured before the batch.

## Checks

All on the committed tree, on Windows.

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, changed files | clean |
| `Tellma.Core.Tests` | 7,978 passed, 2 skipped (Unix file modes; the pinned ICU release) |
| `Tellma.Core.AspNetCore.Tests` | 1,215 passed |
| `Tellma.Core.Abstractions.Tests` | 1,093 passed |
| `Tellma.Distro.Acme.Web.Tests` | 81 passed |
| `SavePersistTests`, `SavePipelineTests`, `CenterTests` on a container | 30 passed |
| Acme `SampleDataTests` on a container | 21 passed |
| Client `build`, `size:check`, `api:check`, `lint`, `typecheck`, `typecheck:emitted` | pass |
| `lint:test`, the fixture's Release build included | 631 passed |
| `@tellma/core` unit tests in full | 5,291 passed, no NG0205 |
| Acme client Release build, lint, unit tests | 0 errors, 0 warnings; clean; 48 passed |
| Acme browser specs, `chromium` and `chromium-ar`, on a container | 82 passed, 4 skipped (the right-to-left widths in English) |

The browser specs are `credit-review`, `report-rtl-widths`, `support*`, `telemetry`, `hub-hang`, `keyboard-shell`,
`keyboard-support`, `launcher`, `multi-tab` and `prefs-apply`. Their first run, beside a client build and .NET tests, had 76
passed and 6 failed: `telemetry` (2), `keyboard-support`, `report-rtl-widths` (2) and `support-axe`, on parts not shown in
time. The same specs all passed on a quiet machine.

**Not run:** the rest of the solution's tests, the other client projects' unit tests, the remaining browser specs, Firefox and
WebKit, the nightly and performance tiers, and anything on Linux.

## What to examine hardest

1. `budgets.ts`: the four interactions' starting states, and whether `unmeasurable` can hide a real loss of a chunk.
2. `release-focus.ts`: it runs in every distribution's unit tests. The order of hooks it relies on is Vitest's (last
   registered first) and the Angular builder's (its own setup first).
3. `SchemaJson.PreSerializedMembers`: it serves the document only. `WebOpenApiTests` holds the HTTP options apart.
4. `SaveRun.Descend`: the count of sent rows comes from the first walk, dropped rows included.

## Review 1

### Findings

### Responses
