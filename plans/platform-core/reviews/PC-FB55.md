# PC-FB55: PC-F339 to PC-F343, Excel imports and exports

All five items are from GitHub issue #120.

## Item 1, PC-F339 (71.16): a background run that needs a sign-in was queued, and failed later

### What was wrong

A job has no sign-in to step up, so a background import or export that touches a sensitive securable can never finish.
The start routes did not look. They stored the `core.Imports` row and the job, and the user learned of it from a failure
notice.

### The fix

One scoped helper, `UnattendedWork.Require` (`src/core/Tellma.Core/Access/UnattendedWork.cs`), takes the securables a run
is known to exercise. If one is sensitive it refuses with a 422 that carries the new code `Jobs.InteractiveRequired`,
naming the resource and the action. A service account, which can never sign in, gets `IndividualRequiredException`. A
recent step-up of the caller changes nothing, since the job would not have it. It runs before anything is written.

Every start route calls it through `ExcelJobStarts`:

| Route | Securables checked |
|---|---|
| `import/start` | `Save`. Also `Read` when the mode updates rows, or when a sheet of the entity can hold a reference to look up |
| `export/start`, `export-for-import/start`, a child surface's `export/start` | The root's `Read`, and the `Read` of every entity that a column, a clause or a child sheet reads beyond its related projection (`ExcelRowsOperation.ReadsOf`) |
| The report export's start | The same for the queries the report's document runs. A coded report: its action's own securable |

The checks at run time are unchanged and nothing is elevated. The existing tests of those checks now mark the pair as
sensitive after the start, because the start would refuse it. The conformance kit accepts the refusal for a stack that
has a sensitive securable.

**What users see:** saving users and roles is sensitive by default, so a background import of either is now refused at
once in every distribution. Before, it was accepted and then failed.

## Item 2, PC-F340 (72.22b): a refused import changed its meaning in the background

### What was wrong

When the server found an `import` too large, the dialog sent it to `import/start` with `atomic: false`, so an import that
would have saved everything or nothing could save half. It did this for a sensitive entity too, and the server's message
told the user to use the background.

### The fix

- The dialog sends the same import once, with `atomic: true`, when the plan has `AtomicAllowed`. Without it nothing
  starts: the dialog goes back to the check, which says the rows are saved in parts, and the user starts it there.
- An import that needs the user's sign-in never starts in the background, whether the check or the import found the file
  too large. The check says to split the file, and Import is disabled.
- The message of `Excel.Import.TooLargeForSynchronous` names no route. It says that the background can take the file
  unless the import needs a recent sign-in, and that the file must be split then.

## Item 3, PC-F341 (72.21): a long blank run was read to its end

The search for the header row had no limit. It now reads at most 64 rows **that the sheet stores**, blank ones counted.
If they are all blank and more follow, the sheet is refused with `Excel.Import.HeaderNotFound` (at the sheet, argument
`maxRows`). A sheet that ends within them is empty, as before. `inspect-import`, `import` and `import/start` share the
code. Rows the sheet never stored do not count, so a header on row 900 of an otherwise unused sheet is found, and the
message says so. The mapping and the parse now check their cancellation at every row, not every 1,024.

## Item 4, PC-F342 (72.19): any remedy started a background export

The client started `<route>/start` on a 413 with any remedy at all. The search page now compares the remedy with its own
export's start (`export/start` or `export-for-import/start`), and the report page with `export/start`. Any other remedy,
or none, shows the refusal.

One fixture in `tm-report-export.spec.ts` said `reports/export/start`. The server sends `export/start`
(`ReportExporter.Remedy`), so I corrected the fixture.

## Item 5, PC-F343 (72.11): an export with no chosen order came out by id

The grid shows a stack in its `DefaultOrderBy`, or newest first. The export of the same grid came out by id, oldest
first. A page stream by query or by ids that names no order now takes the surface's default, with the key at the end.
This covers display and editable exports and child surfaces, since all of them stream through `RowsNode`. Every row
(`ExportSource.All`), child sheets, lookups and flat reads stay in key order.

The default goes in as the platform's order and not as the caller's text. So a default that crosses a navigation is not
held against a caller who may not read that path, exactly as in `query`.

## The tests

I saw each of these fail with its rule taken out, apart from the ones named as guards.

| Rule | Test |
|---|---|
| 1: the starts refuse, and store no row | `ExcelBackgroundTests.An_import_start_that_saves_or_reads_under_a_sensitive_securable_is_refused_before_an_import_or_a_job_is_stored`, `An_export_start_that_reads_under_a_sensitive_securable_is_refused_by_every_route_before_a_job_is_stored` |
| 1: the helper, the service account, the reads an export makes | `UnattendedWorkTests` |
| 2: `atomic: true`, once; back to the check in parts; the split | five cases in `tm-import-dialog.spec.ts` |
| 3: the limit, the stored rows, the cancellations | `ImportMappingTests`, six new tests. Four fail without the rule. The other two pin what must stay: a header up to the last row searched, and rows never stored |
| 4: the exact remedy | `tm-search-transfer.spec.ts` and `tm-report-export.spec.ts`, the refusals of another remedy |
| 5: the default order, pages and all | `ExcelExportTests.An_export_that_names_no_ordering_writes_the_rows_in_the_order_its_query_reads_them_across_the_pages`, `ExcelRowSourceTests.A_page_that_names_no_ordering_takes_its_querys_and_every_row_a_dependent_and_a_lookup_the_key` |

`A_background_insert_that_reads_no_stored_row_runs_for_a_stack_whose_read_is_sensitive` guards against refusing too much.
The conformance kit's new branch has no test: no stack that runs the kit has a sensitive securable.

**Changed expectations.** Item 5 changes what an export with no order answers, so the row source and export tests that
expected ascending ids now expect the default order. Item 2 changes `sends a file the tab's import finds too large to
the background once …` from `atomic: false` to `true`, and the browser test of a paused import finds the large file's
text by its new attribute, `data-tm-import-large="parts"`. Item 1 splits `ImportTests.Every_center_user_and_role_import_start_…`:
a center's start is still accepted, and a user's and a role's are now refused with the code, their uploads still usable.
Every other assertion stands. In `search-transfer.spec.ts` the row-limit test now looks for the toast itself, because the
stack's live region says the same words for a moment, and one Arabic run found both.

## Deviations

1. **The code `Jobs.InteractiveRequired`** and its text are my choice. Spec 0019 §12.2 asks for "a message saying that the
   operation requires interactive authentication" and names no code. It sits in a new class, `JobStartCodes`, since any
   work queued for a user can need it.
2. **An Insert import can be refused for a sensitive `Read` alone.** Spec 0019 §12.2 names the update modes only. An
   import that looks up any reference also requires the stack's own `Read` at run time, in Insert mode too. The start
   reads no file, so it refuses whenever the entity or a child sheet has a reference column, even if the file leaves it
   out. An entity without references is not refused.
3. **The dialog also refuses the update modes when only `Read` is sensitive.** Spec 0030 §13.3 names `Save` alone. For
   deviation 2's Insert case it does not look ahead, and shows the server's refusal.
4. **"Its rows are saved in parts" shows whenever a large file has no `AtomicAllowed`**, not only after an `import` found
   it too large.

**What only the run finds**, and still refuses there: a reference in the file to another sensitive entity, what a coded
report reads inside, and a pair that becomes sensitive while the job waits. An export whose filter does not compile is
still accepted at the start and fails in the job, as an existing test requires.

## Spec sentences to change

- 0019 §12.2: name the code `Jobs.InteractiveRequired`, and add to the `import/start` bullet "or its `Read` is and a sheet
  can hold a reference". Appendix A: a row for the code.
- 0020 §3.5: name the shared check and its code.
- 0030 §13.3: "A sensitive Save never goes to the background" also covers the update modes under a sensitive `Read`; the
  background bullet gains the sentence about parts.

`ARCHITECTURE.md` says nothing that disagrees.

## Sizes

No limit was raised. The import dialog's two chunks were nearly full, so I simplified them: one paragraph for a large
file in place of three, the modes' and statuses' label keys made from their names, and shorter tests of the wire's
values. No behaviour was meant to change there; please read those lines as part of this review.

| Budget (gzip KB) | Before | After | Limit |
|---|---|---|---|
| `tm-import-dialog` chunk | 4.94 | 4.98 | 5 |
| `tm-import-check` chunk | 3.95 | 3.98 | 4 |
| `tm-search-export-run` chunk | 1.36 | 1.36 | 1.5 |
| `tm-report-export` chunk | 0.96 | 0.96 | 1 |
| `tm-search-transfer` chunk | 2.68 | 2.69 | 3 |
| `@tellma/locale-ar/search-strings` | 3.37 | 3.46 | 3.5 |
| Acme initialJs | 243.85 | 243.84 | warns at 244 |
| Acme searchRoute | 121.79 | 121.79 | 122 |
| Acme detailsRoute | 93.95 | 93.95 | 94.5 |
| Acme corePrimaryFirstFrame | 56.32 | 56.30 | 56.5 |

The library rows were measured here on both sides. The Acme "before" is PC-FB54's last measure. Nothing in the boot
script changed. The dialog and check chunks have about 20 bytes left each.

## Checks

`TELLMA_TEST_SQL` unset; the integration and browser tests ran on SQL Server containers.

| Check | Result |
|---|---|
| `Tellma.slnx`, build | succeeded, 0 warnings |
| `Tellma.Core.Tests`, in full | 7,931 passed, 2 skipped |
| `Tellma.Core.Abstractions.Tests`, in full | 1,090 passed |
| `Tellma.Core.IntegrationTests`: the Excel classes, the row source, report exports and child roots, localized names, every conformance class | 234 passed, 39 skipped by the kit's own rules |
| `Tellma.Core.AspNetCore.IntegrationTests`: exports, imports, report operations | 8 of 9. The ninth expected the start item 1 refuses; with its new expectation the imports class passes, 3 of 3 |
| `Tellma.Core.Testing.Tests`, in full | 175 passed, 1 skipped |
| `dotnet format` of the changed C# files | clean |
| Client `lint`, `lint:test`, `typecheck`, `typecheck:emitted`, build, `size:check`, `api:check` | clean. One golden changed: two new members of the import dialog's harness |
| `ng test core`, in full | 5,132 of 5,139. The seven others, in files this batch does not touch (dashboard editor, report studio, report parameters, tenant shell, HTTP API), ran out of their waits beside the browser suite, and `tm-import-details.spec.ts` reported one stray error. Those six files alone: 332 passed, no error |
| `ng test core-testing`; the Acme client's unit tests | 95 and 42 passed |
| Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Acme E2E, en and ar: search-transfer, transfer-pages, import-confirmation, report-journeys | the first run passed 26 of 32, 1 skipped. Three failed: two on the renamed attribute, one on the live region (see Changed expectations); two did not run after them. With the tests corrected, search-transfer and import-confirmation pass, 12 of 12 |

**Not run:** the other integration classes and unit projects, the Acme integration tests, the rest of the Acme E2E suite,
the showcase, and anything on Linux.

## What to examine hardest

- **`ExcelJobStarts.LooksUp` and `ExcelRowsOperation.ReadsOf`**: that they name every read the run is certain to make, and
  none it does not make. Too few brings the late failure back, too many refuses an export that would work.
- **`TmImportDialog.run`** after the 413: it goes back to the check and calls itself once. The plan then says
  `requiresBackground`, which is what stops a second round.
- **`RowsNode.Admit`**: which roots take the default order.
- **`ImportMapper.MapSheet`**: the refused sheet returns early, so column overrides on it raise no second error.

## Review 1

### Findings

### Responses
