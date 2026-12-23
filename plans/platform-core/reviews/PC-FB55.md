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
| `import/start` | `Save`. Also `Read` when the mode updates rows |
| `export/start`, `export-for-import/start`, a child surface's `export/start` | The root's `Read`, and the `Read` of every entity that a column, a clause or a child sheet reads beyond its related projection (`ExcelRowsOperation.ReadsOfAsync`). An empty list of ids, which asks for the template, reads the root alone |
| The report export's start | The same for the queries the report's document runs. A coded report: its action's own securable |

A path the caller may not read at all is refused first, as the run would refuse it (`UnattendedReads`), so they are not
told to sign in for something they still could not do.

An Insert reads stored rows only when the file names one, and only the job reads the file. After pass 1 has parsed the
whole file, and before the first chunk is saved, the job checks the values that every chunk still has to look up. If one
needs a sensitive `Read`, the run is refused with the start's own code. Nothing is saved by then.

The checks at run time are otherwise unchanged and nothing is elevated. The existing tests of those checks now mark the
pair as sensitive after the start, because the start would refuse it. The conformance kit accepts the refusal of a start
when the pair it names is marked sensitive and is one that the run needs (`BackgroundStartRefusals`).

**What users see:** saving users and roles is sensitive by default, so a background import of either is now refused at
once in every distribution. Before, it was accepted and then failed.

## Item 2, PC-F340 (72.22b): a refused import changed its meaning in the background

### What was wrong

When the server found an `import` too large, the dialog sent it to `import/start` with `atomic: false`, so an import that
would have saved everything or nothing could save half. It did this for a sensitive entity too, and the server's message
told the user to use the background.

### The fix

- The dialog sends the same import once, with `atomic: true`, when an atomic run is allowed. Otherwise nothing starts: the
  dialog goes back to the check, which says that nothing is imported yet and that Import saves the rows in parts.
- Whether it is allowed comes from the refusal, in the argument `atomicAllowed`, because the parser has the true counts
  and the plan had too low ones. One rule, `AtomicImportCeiling`, answers it for the plan, the refusal and the job. A file
  refused for its bytes has no counts, so the argument is absent and the plan's value stands.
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
| 1: the helper, the service account, the reads an export makes, a path the caller may not read, the empty list of ids | `UnattendedWorkTests` |
| 1: a lookup under a sensitive read stops the job before any chunk is saved | `ExcelBackgroundTests.A_background_insert_whose_last_chunk_names_a_row_…`, `ImportSessionTests`, `UnattendedWorkTests` |
| 1: which refusals the conformance kit accepts | `BackgroundStartRefusalsTests` |
| 2: `atomic: true`, once; back to the check in parts; the split; the refusal's answer over the plan's; the note read out | eight cases in `tm-import-dialog.spec.ts` |
| 2: the refusal says whether an atomic run is allowed | `ImportSessionTests`, over sheets whose stored dimension is too small |
| 3: the limit, the stored rows, the cancellations | `ImportMappingTests`, six new tests. Four fail without the rule. The other two pin what must stay: a header up to the last row searched, and rows never stored |
| 4: the exact remedy | `tm-search-transfer.spec.ts` and `tm-report-export.spec.ts`, the refusals of another remedy |
| 5: the default order, pages and all | `ExcelExportTests.An_export_that_names_no_ordering_writes_the_rows_in_the_order_its_query_reads_them_across_the_pages`, `An_export_of_a_stack_that_declares_an_ordering_writes_its_ties_…`, `ExcelRowSourceTests.A_page_that_names_no_ordering_takes_its_querys_and_every_row_a_dependent_and_a_lookup_the_key` |

`A_background_insert_that_reads_no_stored_row_runs_for_a_stack_whose_read_is_sensitive` and
`A_background_insert_with_blank_references_runs_…` guard against refusing too much.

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
2. **An Insert import can still fail in the job for a sensitive `Read`.** `import/start` refuses exactly what spec 0019
   §12.2 names. A file that names a stored row also needs the stack's own `Read`, and the `Read` of the entity it names.
   Only the job learns that, so it refuses there, before it saves anything. The same point now also refuses a caller
   whose own `Read` was denied, where a later chunk used to.
3. **The dialog also refuses the update modes when only `Read` is sensitive.** Spec 0030 §13.3 names `Save` alone. This
   is the server's rule for `import/start`.
4. **The note that Import saves the rows in parts shows whenever a large file has no `AtomicAllowed`**, not only after an
   `import` found it too large.
5. **A caller with an old sign-in still steps up before an Excel start refuses them.** The start routes are authorised by
   the shared `ApiActionInvoker.AuthorizeAsync`, which every action route uses and which asks for the step-up before any
   Excel code runs. Answering earlier would change that shared check, so I left it, as decided for R1-5. The securables a
   report's start checks itself are now answered with the grant known and no step-up asked.

**What only the run finds**, and still refuses there: a value in the file to look up under a sensitive `Read`, the stack's
own or another entity's, before anything is saved; what a coded report reads inside; and a pair that becomes sensitive
while the job waits, or between two of its chunks, when the chunks already saved stay saved. An export whose filter does
not compile is still accepted at the start and fails in the job, as an existing test requires.

## Spec sentences to change

- 0019 §12.2: name the code `Jobs.InteractiveRequired`, and say that the job refuses an import whose file names a stored
  row under a sensitive `Read` before it saves a chunk, with that code in the outcome. Appendix A: a row for the code.
- 0019 §2.3 and Appendix A: `Excel.Import.TooLargeForSynchronous` gains the argument `atomicAllowed`, absent when the rows
  were not counted.
- 0020 §3.5: name the shared check and its code.
- 0030 §13.3: "A sensitive Save never goes to the background" also covers the update modes under a sensitive `Read`; the
  background bullet gains the sentence about parts; and the resend after a 413 goes by the refusal's `atomicAllowed`, and by
  the plan's only when the refusal has none.

`ARCHITECTURE.md` says nothing that disagrees.

## Sizes

No limit was raised. The import dialog's two chunks were nearly full, so I simplified them: one paragraph for a large
file in place of three, the modes' and statuses' label keys made from their names, and shorter tests of the wire's
values. No behaviour was meant to change there; please read those lines as part of this review.

| Budget (gzip KB) | Before the batch | Round 1 | After the review fixes | Limit |
|---|---|---|---|---|
| `tm-import-dialog` chunk | 4.94 | 4.98 | 4.99 | 5 |
| `tm-import-check` chunk | 3.95 | 3.98 | 3.99 | 4 |
| `tm-search-export-run` chunk | 1.36 | 1.36 | 1.36 | 1.5 |
| `tm-report-export` chunk | 0.96 | 0.96 | 0.96 | 1 |
| `tm-search-transfer` chunk | 2.68 | 2.69 | 2.69 | 3 |
| `@tellma/locale-ar/search-strings` | 3.37 | 3.46 | 3.48 | 3.5 |
| Acme initialJs | 243.85 | 243.84 | 243.84 | warns at 244 |
| Acme searchRoute | 121.79 | 121.79 | 121.79 | 122 |
| Acme detailsRoute | 93.95 | 93.95 | 93.96 | 94.5 |
| Acme corePrimaryFirstFrame | 56.32 | 56.30 | 56.30 | 56.5 |

The library rows were measured here on both sides. The Acme "before" is PC-FB54's last measure. Nothing in the boot
script changed. The dialog chunk had 9 bytes left and the check chunk 6; the merge with PC-FB52 used them up, and the
trim after it is below. To fit the review fixes I shortened a few conditions in both, and in the check took out one wrapping `<span>` and
a `vertical-align: middle`, which is what a table cell has anyway.

### After the merge with PC-FB52

PC-FB52's failure handling took the merged dialog over its limit. No limit was raised.

| Budget (gzip KB) | Merged | After the trim | Limit |
|---|---|---|---|
| `tm-import-dialog` chunk | 5.02 | 4.94 | 5 |
| `tm-import-check` chunk | 4.00 | 3.96 | 4 |
| `@tellma/core/import-result` | 2.85 | 2.91 | 3 |

The room came from work that was done twice:

- The result view and the check step each worded an error and labelled a column. They now share the view's helpers
  (`tm-import-errors.ts`, internal exports of `@tellma/core/import-result`), with the reader of an array's objects.
- The value editor, the child files editor and the dialog each built the "file too large" message. They now share
  `ɵtmFileTooLarge` of `@tellma/core/entity`.
- The dialog kept the warnings to confirm in a field and in a signal. The signal is enough.
- The dialog read the remembered mode and key as it was created, and again with every picked file. Only the second read
  was ever used.
- The dialog guarded the check's outlet against a missing component, which `NgComponentOutlet` does itself.

Four new cases in `tm-import-dialog.spec.ts` cover where the two batches meet: a background start, after the tab's
import was refused as too large, whose outcome is unknown (sent on whole, or started by the user in parts), that provably
failed, or that was refused with errors. Each failed without its rule.

## Checks

`TELLMA_TEST_SQL` unset; the integration and browser tests ran on SQL Server containers.

After the trim, on the merged branch:

| Check | Result |
|---|---|
| Client build, `size:check`, `api:check`, `lint`, `lint:test`, `typecheck`, `typecheck:emitted` | clean; no golden changed |
| `ng test core`: search, import-result, entity, entity-editing, the child files and the transfer pages | 1,079 of 1,080. The first case of `tm-import-dialog.spec.ts` ran out of its wait for the search page to load; that file alone: 40 passed |
| Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Acme E2E, en and ar: search-transfer, transfer-pages, import-confirmation | 14 passed |
| `Tellma.slnx`, build | succeeded, 0 warnings |
| `Tellma.Core.IntegrationTests`: the Excel and Jobs classes | 312 passed |
| `Tellma.Core.Tests`, in full | 7,977 passed, 2 skipped |

After the review fixes:

| Check | Result |
|---|---|
| `Tellma.slnx`, build | succeeded, 0 warnings |
| `dotnet format` of the changed C# files | clean, after two simplified names in XML comments, the only C# change after the tests below ran |
| `Tellma.Core.Tests`, in full | 7,943 passed, 2 skipped |
| `Tellma.Core.Testing.Tests`, in full | 186 passed, 1 skipped |
| `Tellma.Core.Abstractions.Tests`, in full | 1,090 passed |
| `Tellma.Core.IntegrationTests`: the Excel classes, the row source, the report run, export, coded and child root classes, localized names, the query and save pipelines, every conformance class | 346 passed, 39 skipped by the kit's own rules |
| `Tellma.Core.AspNetCore.IntegrationTests`: exports, imports, report operations | 9 passed |
| Client `lint`, `lint:test`, `typecheck`, `typecheck:emitted`, build, `size:check`, `api:check` | clean; no golden changed |
| `ng test core`, `tm-import-dialog.spec.ts` and `tm-search-transfer.spec.ts` | 60 passed |
| Acme Release publish, with its budgets | 0 errors, 0 warnings |
| Acme E2E, en and ar: search-transfer, import-confirmation | 12 passed |

Not run again: the rest of `ng test core`, `ng test core-testing`, the Acme client's unit tests, and the
transfer-pages and report-journeys browser specs.

In round 1:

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

**Not run in either round:** the other integration classes and unit projects, the Acme integration tests, the rest of the Acme E2E suite,
the showcase, and anything on Linux.

## What to examine hardest

- **`ExcelRowsOperation.ReadsOfAsync`**: that it names every read the run is certain to make, and none it does not make.
  Too few brings the late failure back, too many refuses an export that would work.
- **`ImportSession.ReadsFrom`**: that it names what the chunks look up, and nothing they bind within the file. It counts a
  row that an earlier chunk saved, because the later chunk's save checks it as a stored row.
- **`TmImportDialog.run`** after the 413: it goes back to the check and calls itself once. The answer it keeps then says
  `requiresBackground`, which is what stops a second round, and holds the refusal's `atomicAllowed`.
- **`RowsNode.Admit`**: which roots take the default order.
- **`ImportMapper.MapSheet`**: the refused sheet returns early, so column overrides on it raise no second error.

## Review 1

### Findings

Range `4453a0f60...f0b3951be`, reviewed by reading only (D-424). Nothing was built or run. CI skipped this branch's push,
so the check table above is the only evidence that the tests ran.

**Verdict: fix or rule on the two majors, then land. 0 blocking, 2 major, 6 minor.**

#### R1-1 (major): an Insert import that would have worked is refused (deviation 2)

`src/core/Tellma.Core/Excel/ExcelJobStarts.cs:126`, `:162-165`.

- **What happens.** With a sensitive `Read`, `import/start` refuses an Insert whenever the entity or a child sheet has an
  editable reference, whatever the file holds. The run asks for the stack's own `Read` only when it has a value to look
  up (`ExcelImports.cs`, where `session.LookupsFor` has queries). A blank cell, a row of the same chunk and a missing
  column need no lookup.
- **Scenario.** `Save` is not sensitive and `Read` is. The user imports 12,000 new rows and leaves the optional "Parent"
  column out. The job would finish. The start says that the work needs a recent sign-in, which is untrue, and signing in
  again does not help. The dialog has just said that the file imports in the background (deviation 3). The only way out
  is to split the file.
- **Against.** Spec 0019 §12.2 refuses for `Read` only when "the mode updates rows". Deviation 2 is honest about the
  cost, but it refuses on what might be read, not on what is certain. The row
  `[InlineData(Nodes, ImportMode.Insert, true, false, Read)]` (`ExcelBackgroundTests.cs:608`) pins this with a template.
- **Fix.** Drop `|| LooksUp(…)` from the start. Refuse in the job after pass 1, before the first chunk, when the parsed
  session has a value to look up and `Read` is sensitive. That also stops an import that commits some chunks and then
  meets its first lookup. Otherwise it needs the owner's ruling and the spec change listed above.

#### R1-2 (major): a one-sheet file the check undercounted can no longer be imported from the dialog

`client/projects/core/tellma-core/search/src/tm-import-dialog.ts:597-604`, `src/core/Tellma.Core/Excel/ImportMapper.cs:677-682`,
`src/core/Tellma.Core/Excel/ImportJobHandler.cs:104-115`.

- **What happens.** After the 413 the dialog trusts `atomicAllowed` from the same plan that undercounted the rows. By
  default the synchronous row limit and the ceiling on parent rows of one save are both 10,000. In a file with no child
  sheet every row is a parent row. So a file refused for its rows is always above the parent ceiling too, and the atomic
  job always ends in `Excel.Import.TooLargeForAtomic`.
- **Scenario.** A streaming tool wrote a sheet dimension that is too small. The file has 15,000 customers. Import, 413,
  the atomic job starts and the dialog closes. A failure notice then says "Import it in parts instead". Opening the file
  again gives the same small count, so the check shows neither the large-file note nor the choice, and Import ends the
  same way. The message names a way out that the dialog does not offer. Before this commit the file was imported, though
  in parts without asking.
- **Against.** Spec 0030 §13.3 asks for exactly this resend, and the notes of #120 accept that the job "can still end"
  so. Neither says that it always does for an ordinary file, or that no way forward is left. The dialog tests mock the
  start, so they cannot show it. Files whose rows are mostly child rows do work.
- **Fix.** The parser counts the whole file before it refuses (`ImportParser.cs:463-482`). Let the 413 say whether an
  atomic run of the true counts is allowed, and use that in place of the plan's value. When it is not, the existing
  branch returns to the check in parts, and the user decides. Watch the chunk: it is at 4.98 of 5 KB.
- **To settle by running:** import a one-sheet file of 10,001 rows whose dimension says 10, with the default limits.

#### R1-3 (minor): the start says "sign in" to a caller who may not read the path at all

`src/core/Tellma.Core/Crud/Query/QueryTraversalRule.cs:151-154`, `src/core/Tellma.Core/Crud/ExcelRows/ExcelRowsOperation.cs:112-129`,
`src/core/Tellma.Core/Reports/ReportEngine.Run.cs:158-164`.

- **Scenario.** `FullReads` walks as if every read were unrestricted. A caller who has no `Read` on a sensitive entity
  exports a column of it beyond the related projection. The start answers `Jobs.InteractiveRequired`: run it while you
  wait. They do, and get the 403 for a restricted path. The run itself puts refusals before the step-up.
- **Effect.** Bad advice, and the caller learns that the entity's read is sensitive. No row or value is disclosed.
- **Fix.** Check the traversal refusals under the caller's own decisions first, then the sensitive pairs.

#### R1-4 (minor): the background template is refused for columns it never reads

`src/core/Tellma.Core/Crud/ExcelRows/ExcelRowsOperation.cs:112`, `src/core/Tellma.Core/Excel/ExcelJobStarts.cs:66`.

`export-for-import/start` with `ids: []` asks for the template. The run returns no rows before it plans a statement or
checks a path (`RowsComposition.cs`). `ReadsOf` still names every entity that the columns, child sheets and reference
keys reach, so a sensitive one refuses a start that would have worked. The dialog takes its template in the foreground,
so only an API caller sees this. **Fix:** for an empty `ByIds` source, name the root alone.

#### R1-5 (minor): a caller with an old sign-in steps up, and is then refused anyway

`src/core/Tellma.Core/Excel/ExcelJobStarts.cs:83`, `:131`; `src/core/Tellma.Core/Reports/ReportEngine.Run.cs:153`.

The ordinary permission check of the start route runs first and asks for the step-up on a sensitive `Read` or `Save`.
The user signs in again, the start is sent again, and only then is it refused for good. A grid export whose count is
over the limit goes straight to `export/start`, so it takes this path. **Fix:** on a start route, answer the sensitive
root pair with `Jobs.InteractiveRequired` once the grant is known and before the step-up is asked. If the order is
accepted, say so under Deviations. I read this order in the code and did not see it in a browser.

#### R1-6 (minor): the return to the check is silent for a screen reader

`client/projects/core/tellma-core/search/src/tm-import-dialog.ts:602-608`, `:483`; `tm-import-check.ts:359`.

When the 413 comes back without `atomicAllowed`, focus goes to the check's lead, which still gives the undercounted
number of rows. The note that changed (`data-tm-import-large`) is a plain paragraph further down. A screen-reader user
hears the same first line again, and not that nothing was imported or that Import now saves in parts. A sighted user
may miss it too. **Fix:** tie the note to the lead with `aria-describedby`, or focus the note on this one return. The
check chunk is at 3.98 of 4 KB.

#### R1-7 (minor): the conformance kit accepts more than the rule refuses, and misses a case

`src/core/Tellma.Core.Testing/Crud/StackConformanceTests.Operations.cs:70`, `:79-82`, `:102-105`.

The untested branch does matter, because distributions run this kit.

- **Too wide.** Any sensitive securable of the stack excuses every start. If only `Save` or `Delete` is sensitive, an
  `export/start` that is wrongly refused still passes. The kit would hide exactly the over-refusal of R1-1.
- **Too narrow.** A stack with no sensitive securable, whose export reads another, sensitive entity, is rightly refused
  and fails the kit.
- **Fix.** Read the refusal's `resource` and `action`. Accept it when that pair is registered as sensitive and fits the
  route: `Read` for an export, the stack's own `Save` or `Read` for an import. Add a kit test with a marked securable.

#### R1-8 (minor): no database test exports a stack with a declared default order

`test/core/Tellma.Core.IntegrationTests/Excel/ExcelExportTests.cs:186`.

#120 asks for a stack that declares `DefaultOrderBy` and for ties across a page boundary. The new test covers
stacks that fall back to `Id desc`, where no two rows tie. The declared default is pinned only as statement text, in
`ExcelRowSourceTests`. **Fix:** export a stack with a declared, non-unique default over two pages, and compare with the
order of its query.

#### Read and found sound

- **PC-F339.** Every Excel and report start passes the check before a row or a job is stored. The checks at run time
  are unchanged. Apart from R1-3 and R1-4, the reads named are those the run's traversal checks.
- **PC-F340.** The dialog cannot start twice or loop, and nothing starts in parts unless the user presses Import under
  the note. Close is blocked while it runs, and a changed file resets every choice.
- **PC-F341.** 64 stored rows, blank ones counted, the early return, `maxRows` and both languages agree with 0019 §7.4.
- **PC-F342.** Each export starts only on its own remedy.
- **PC-F343.** Only the paged root takes the default order. The key ends every ordering, nulls and ties included, and a
  default that crosses a navigation is treated as in `query`.
- **The lines simplified for size** keep their behaviour, texts and attributes. A sheet status the client does not know
  would now lack a label, but the server has only the five.

### Responses

All eight are answered below. "Failed without the fix" means that I took the fix out, ran the named test, saw it fail,
and put the fix back.

**R1-1: fixed as proposed.** `import/start` refuses for a sensitive `Save`, or a sensitive `Read` when the mode updates
rows, and for nothing else. `LooksUp` is gone. The job asks `ImportSession.ReadsFrom` what every chunk still to come
looks up, after pass 1 and before the first save. `ExcelRowsOperation.RequireLookupsAsync` then refuses the run if one of
those reads is sensitive, with the start's code, `Jobs.InteractiveRequired`. The point covers a reference to **another**
sensitive entity too, and a row that names one an earlier chunk saved. What can still fail after a chunk was saved is a
pair that becomes sensitive while the job runs, and an update-mode chunk whose `Read` became sensitive while it waited.
- `A_background_insert_with_blank_references_runs_…`: failed with the start's old rule put back.
- `A_background_insert_whose_last_chunk_names_a_row_…_is_refused_before_any_chunk_commits`, by code and by identity:
  both failed without the job's check.
- `UnattendedWorkTests.Lookups_are_refused_ahead_of_their_run_…` (another entity) and
  `ImportSessionTests.The_reads_of_the_chunks_left_…`: failed without the targets and without the saved rows.

**R1-2: fixed as proposed.** The refusal carries `atomicAllowed`, worked out from the parser's counts by the rule the plan
and the job use (`AtomicImportCeiling`). The dialog goes by it, and by the plan's value when it is absent. If it is
false, the dialog returns to the check in parts.
- `ImportSessionTests.The_refusal_of_a_file_that_declares_fewer_rows_than_it_holds_…`: a one-sheet file with a lowered
  limit and a stored dimension that is too small, over each ceiling. All four cases failed without the argument.
- `tm-import-dialog.spec.ts`: the refusal's `false` over a plan that allowed it, and its `true` over a plan that did not.
  Both failed with the plan's value used. The existing cases cover the absent argument.
- I did not import a file of 10,001 rows under the default limits.

**R1-3: fixed.** The start walks the paths under the caller's own decisions first, and refuses a path they may not read as
the run would (`UnattendedReads`). The run and the start build that refusal in one place, `QueryTraversalRule.Refused`.
- `UnattendedWorkTests.A_caller_who_may_not_read_a_path_…` (a column, a filter), `A_path_refused_from_a_stale_set_…` and
  `ExcelBackgroundTests.An_export_start_that_reads_under_a_sensitive_securable_…`: failed without it.

**R1-4: fixed.** An empty list of ids names the root alone.
- `UnattendedWorkTests.An_export_of_no_row_reads_nothing_beyond_its_root`: failed without it.

**R1-5: fixed for the securables a report's start checks itself, left for the route's own check.** The report's root and a
coded report's securable are now checked for the grant alone, so no step-up is asked there, and a caller without the
grant gets the ordinary refusal. Every action route, though, is authorised by the shared
`ApiActionInvoker.AuthorizeAsync`, step-up included, before any Excel code runs. Changing that is what you asked me not
to do. It is deviation 5.
- `UnattendedWorkTests.A_start_requires_the_callers_grant_and_leaves_a_sensitive_one_to_the_refusal_…`: failed without it.

**R1-6: fixed.** The lead is described by the note (`aria-describedby`), so the note is read when the lead takes focus.
The note in parts now says: "This file is large. Nothing is imported yet: Import saves its rows in parts, in the
background." The Arabic says the same. Focusing the note instead needs a flag for this one return, which I judged to cost
more bytes; I did not measure it.
- `tm-import-dialog.spec.ts`, "describes the lead that takes focus by the note of a large file …": failed without it.

**R1-7: fixed.** The kit reads the pair that the refusal names (`BackgroundStartRefusals`). The pair must be marked
sensitive. For an import it must be the stack's own `Save`, or its `Read` when the body's mode updates rows. For an export
it must be a `Read`, of any entity.
- `BackgroundStartRefusalsTests`: 7 of its 11 cases failed with the old, wider rule.

**R1-8: fixed.** `ExcelExportTests.An_export_of_a_stack_that_declares_an_ordering_writes_its_ties_…` exports a stack with a
declared default whose ties run past a page's end, in both kinds of export, and compares them with its query. It failed
with the key order used.
