# PC-ML01: Numbered multilingual slots (Name1, Name2, Name3, with a virtual Name)

## Implementer notes

This hand-over holds stages 0 and 1 of the design, and PC-F302. Stage 2, the rename itself, is not
started. Base 0ba9ad665.

| Commit | What |
|---|---|
| `PC-ML01: stage 0 (scripts)` | `rename.mjs`, `sweep.mjs` and `regenerate.mjs`, in `plans/platform-core/tools/numbered-slots/` |
| `PC-ML01: stage 1 (server)` | A multilingual group is named by `MultilingualGroup.Name`, never by its first slot's property |
| `PC-ML01: stage 1 (client)` | The same, by `property.multilingual.group` |
| `PC-ML01: fix PC-F302 (...)` | The GL recording in `@tellma/module-gl/testing`; a generic `recordings` option in the kit |
| `PC-ML01: review 1 fixes` | The sites review 1 found, fixed in stage 1 where nothing changes today; the rest in "Stage 2: by hand" |
| `PC-ML01: merge platform-core` | 9faa8ddf8, with PC-FB44, PC-FB45 and PC-FB46 |
| `PC-ML01: fix PC-F303 (...)` | Two tests of `ContextLoader`, and a sentence in Core's README |
| `PC-ML01: review 2 fixes` | The places review 2 found, and a recording of the stored documents' shapes |

### Stage 0: the scripts

- **`rename.mjs`** numbers slot 1 of every `[Multilingual]` group, and of the types that copy a group
  without the attribute (`manifest.json`). It then builds, fixes each position the compiler proves
  reads a renamed member, and builds again until a strict build is clean.
  - The server side was run for real on this tree, then restored. It took 12 builds in two runs and
    changed 158 files, about 390 of the edits being positions the compiler named. The final strict
    `--no-incremental` build was clean.
  - The trial found three defects, all fixed. A record's documentation tag was edited at a stale
    offset. The compiler points at the dot of a `?.Name`, not at the name. An override (CS0115) was
    not recognised.
  - It prints a "Review by hand" list: about 40 `nameof` sites and one anonymous object. **The list
    covers one run only**, so keep the log of the first run.
  - The client side was only dry-run. After the workspace's builds it emits Acme's entity types again,
    then compiles Acme's client, with its templates and specs, and its E2E project. All three commands
    run clean on today's tree.
  - It edits only the files it scans. A diagnostic in any other file stops it before it writes that
    round.
- **`sweep.mjs`** lists the bare names no compiler checks, against `ledger.json`. Every production
  line is reviewed, on the server, in the client and in Acme. In all, 3,295 lines hold a bare name:
  65 to change, 685 settled, and 2,545 unreviewed, all of them in tests, which are stage 2's.
  - It also reads lower-case wire names in C# strings and JSON pointers, a bare name before `${`, and
    `${x}2` beside `${x}3`.
  - In TypeScript it reads an unquoted key beside its slot 2 or 3 (`title: null, title2: null`). The
    compiler accepts any key in free JSON and beside a spread. An unquoted key with no such neighbour
    is still not reported.
  - `--fix` never changes a line where code completes the name, unless the ledger holds the whole new
    line (`"to"`).
  - Its last line counts what it does not judge: 1,612 lines in 444 files. I read the 61 in
    `src/` and those of the client's production code: none names a slot.
  - `words.mjs` says which spellings it finds, `scope.mjs` what `rename.mjs` may edit.
    `node --test "plans/platform-core/tools/numbered-slots/*.test.mjs"` runs their 35 tests.
- **`regenerate.mjs`** was only dry-run: there is nothing to regenerate yet.

### Stage 1: what changed

Today the group's name equals its first slot's property name, so no output can change. The proof is
that no golden or fixture changed. Review 1 added one exception, a child grid's error focus (R1-C5).

**Server.**

| File | Change |
|---|---|
| `Client/ClientEntityModel.cs` | The label source and the display-name rule's source are the group's name |
| `Localization/LabelProvider.cs`, `ConventionalStringKeys.cs` | Labels and string keys are the group's |
| `Reports/ReportPath.cs` | The last segment is looked up as a group by name before it is looked up as a scalar |
| `Data/Metadata/EntityMetadataBuilder.Parts.cs` | The inferred natural key and the declared display-name source find the group by its name |
| `Excel/DisplayColumns.cs`, `HeaderCandidates.cs` | The group is matched and labelled by its name |
| `Excel/ExportPlanner.cs` | Column paths, accepted column names, the reference key a request names, and the natural key kept in a subset |
| `Excel/ImportPaths.cs` | A path names a group or a slot. Only the group's name follows the column's language |
| `Sharing/ShareCommands.cs`, `Tellma.Core.Mcp/Describe/EntityDescriber.cs` | The display name's text |

**Client.** `resolve()` in `tm-entity-model.ts`, the path picker's tree, the config check's resolver,
and the select plan's column key.

**Added after review 1.**

| File | Change |
|---|---|
| `Core.Abstractions/Entities/MultilingualSlots.cs` | New: the one place the server spells a slot's name from its group's. The convention, the metadata builder, `LocalizedText`, `ActionArguments`, the save checks, the report validator and schema, and the dashboards' read-through use it |
| `Reports/ReportLayout.cs`, `ReportLayout.Pivot.cs` | A column's header finds the group by name. A pivot's texts are read by the slots' own names |
| `Excel/HeaderCandidates.cs` | The group's name is a technical header of its own, alone and behind a navigation |
| `core/private/src/tm-slot-name.ts` | New: the client's one place, for the report studio, the reports and the dashboards |
| `core/search/src/tm-search-model.ts` | A natural key is "in the display name" by its group |
| `core/details/src/tm-child-grid-view.ts` | An error's member finds a text column by any of its slots. Slot 2 now focuses its cell; before, only slot 1 did. **Accepted deviation:** it makes slots 2 and 3 behave as slot 1 does |

`TM_TEST_CODE_RESTRICTIONS`, a new export in `core-tools.eslint.api.md`, is accepted too.

**Added after review 2.**

| File | Change |
|---|---|
| `Crud/Query/QuerySurfaces.cs`, `StackDescriptorBuilder.cs` | One search convention, which takes the slots from the group `Name` and matches only `Name` and `Code` by name |
| `core/dashboards/src/tm-dashboard-gallery.ts`, `tm-dashboard-editor.ts` | The gallery's order, and a new widget's six text members, by the slots' helper |
| `core/report-studio/src/tm-studio-item-editor.ts` | A label's placeholder is asked for with the term's path and expression only, so it names no slot |
| `client/tools/goldens/stored-doc-shapes.mts`, its recording and its spec | New: a stored document's shape beside its versions |

**Tests.** Each side has a model whose first slot is numbered too, so no property has the group's
name: `Infrastructure/NumberedMetadata.cs`, and `tmNumberedSlots()` in `tm-entity.testing.util.ts`.
Run against the sources before stage 1, 13 of the first 16 server cases and all 4 first client tests
fail. The existing suites cannot fail, because the two names are equal there.

- **Covered by a numbered model.** Server: `ImportPaths`, `HeaderCandidates`, `ExportPlanner`,
  `DisplayColumns`, `LabelProvider`, `ConventionalStringKeys`, `ReportPath` and `ReportLayout`.
  Client: `resolve()`, the path picker, the config check, the select plan, the search defaults and the
  child grid.
- **First exercised by stage 2.** `EntityMetadataBuilder` and `ClientEntityModel`, which read a real
  EF model, `ShareCommands`, and `EntityDescriber`. These rest on reading.

### Where the design was wrong

1. **`property()` and `#jsonPath` must not alias the group** (design, section 4, stage 1). A group is
   not a property. An alias would hide a missed rename, and `Name` and `Name1` would share one wire
   name. Both are unchanged.
2. **Sites it lists that need no change**: `ImportMapper`, `ImportParser` and `ImportSession.Resolve`
   compare physical natural keys. `QuerySearch`, `DisplayNames`, `RowRules`, `QueryexSchemaProvider`
   and `ReportCompiler.Planner` read the slots. `StackDescriptorBuilder` already uses the group's
   name.
3. **Sites it misses**: `EntityMetadataBuilder` (natural-key inference, display-name source),
   `ExportPlanner`'s natural-key retention and requested reference key, `ClientDisplayNameRule`'s
   source, `ShareCommands`, and `EntityDescriber`'s display name.
4. **The select plan's key belongs in stage 1**, not stage 4. `tm-search-host.ts` links the column
   whose key equals the display name's source, which is the group's name.
5. **`ImportPaths` needed more than a lookup.** `Name` with a language means that language's slot;
   `Name1` with a language must still mean slot 1. The old test was "slot 1", which cannot tell them
   apart.
6. **The paste, drill, landing and display-name vectors have no generators** (section 6). They are
   maintained by hand, so the sweep covers them.
7. **Its hand list for stage 2 is far from complete.** The section "Stage 2: by hand" replaces it. An
   earlier version of this point called `ReportLayout.Pivot.cs` a `nameof` concatenation. It was not:
   it added `2` and `3` to the last word of the column's path, which no compiler or script reports.

### Stage 2: by hand

**The order.** Run `sweep.mjs --fix` first, then `rename.mjs`. Some reviewed lines hold a C# member
that the rename changes too, and the ledger knows them by their text before it. Then do this list.

| File | What to write | What catches a miss |
|---|---|---|
| `Core.Abstractions/Entities/MultilingualSlots.cs` | `NameOf` slot 1 is `group + "1"`; `GroupOf` takes the anchor's `1` off | `MultilingualSlotsTests`, whose expected names change; every model fails to build |
| `core/private/src/tm-slot-name.ts` | Return `` `${group}${slot}` ``. `--fix` writes the type | Its spec; `tm-report-studio.spec.ts`, "writes each content language's title…"; `tm-dashboard-model.spec.ts` |
| `core/src/entity/tm-display-names.ts:139` | `` term(`${rule.source}${slot}`) `` for every slot. The file is in the primary, so it does not import the helper | `tm-display-names.spec.ts`, "before the Entities chunk loads" |
| `Dashboard.cs:37`, `Report.cs:37`, Acme's `Customer.cs:22`, and the test models | Nothing: `rename.mjs` writes the group, `[DisplayNameSource("Title")]` or `("Name")`. Check it, since `nameof(Title1)` would compile and name one plain slot. Stage 3 can go back to `nameof(Title)` | The client entity and stack goldens: `multilingual` turns false. Do not record them before reading this |
| `RoleConfiguration.cs:36`, `UserConfiguration.cs:80`, `SettingsConfiguration.cs:62` | `Name1 =` in the seeds. They are anonymous objects, so they compile unchanged | EF refuses a seed without a required `Name1`: the first migration, and every database test |
| `SaveRun.cs:453, 462`, `PersistFailures.cs:176`, `AttributeWalker.cs:93` and `:419` (the column's own maximum length), `SettingsPatchMerger.cs:440` (required) and `:471` (too long) | The argument `property` is `property.MultilingualGroup ?? property.Name`; `AttributeWalker` is given the group's name by its caller, for both lines; the settings pass `Name` for all three slots. The path keeps the slot | To add, in English and Arabic, through `ProblemRenderer` and through `tm-server-text.ts`: a name left empty where it is required, and a name that is too long, each in slots 1 and 2; and the company's name in the settings, empty and too long. Every one must say the group's label |
| The versions of what a browser keeps: `core/src/state/store/tm-doc-formats.ts` (`tenants`, `me`, `'entity:'`), `core/src/attention/tm-attention-documents.ts:108, 115` (`inbox`, `assignments`), `VersionTagWire.cs:35` (`MeFormatVersion`), `CachedEntitySet.cs:26` (`FormatVersion`) | Raise each by one, then `pnpm run doc-shapes:approve`. `settings` stays: its names are an array | `stored-doc-shapes.spec.mts`, which names each version still to raise. `CacheContractTests.cs:69` and `tm-attention-documents.spec.ts:37-38` pin the old values, so change them too |
| `core/admin/src/roles/tm-role-members.ts:480` (`#label`) | The label of `entities.resolve('core.User', name)`, since no property is called `Name`. In a tenant of two languages the header loses its "(En)" | `tm-role-details.spec.ts`, "heads the names with the metadata's own label…", added now. In English the fallback looks right |
| Acme's `invoice-search.ts:47` | `['Customer.Name1']`, and `` ['Customer.Name1', `Customer.Name${slot}`] `` | `invoice-search.spec.ts`, three lines `--fix` changes |
| `test/core/Tellma.Core.Tests/Infrastructure/NumberedMetadata.cs`, `tmNumberedSlots()` | Delete both and run their tests over the real model. They would number a numbered slot again | The tests that use them: `Name11` |
| `nameof` sites `rename.mjs` prints, about 40 | Nothing in production. The `DisplayNameSource` lines above are not on its list, because it writes those itself. I searched for every other one, and each means slot 1's column. In tests, one by one | The suite each is in |
| `report-document.schema.json`, and the hand-kept vectors | The first by `regenerate.mjs`; `launch-landing-vectors.json` by `--fix`; the display-name, paste and drill vectors by hand | The suites on both sides that read them |

**What `sweep.mjs --fix` writes**, so nobody has to: 42 reviewed production lines, the landing
vectors, and three lines of Acme's invoice spec. The production ones are the SQL and the `GetOrdinal` calls, `Schedule.cs`'s default select, `/me`'s `name1` in `BffEndpoints.cs`, and the
client's member lists. An integration suite reads each SQL statement; `BffEndpointTests` pins `/me`,
and its own expected line is among the unreviewed test lines.

**Stays the group's.** `StringKeyConventions.cs:43`, and every line the ledger calls logical.

**What stage 2 found beyond this list.** After a merge, run the scripts again and look for new code of
these kinds. The tests reported each one.

- **The property an error names is its group.** `PropertyArguments` has the rule. `AttributeWalker`,
  `SaveRun`, `PersistFailures`, `SettingsPatchMerger` and the pack's checks use it. The path keeps the
  slot.
- **A body that names a group is refused**, 400 `bad-request`, at any depth, with
  `reason: "localized-member"` and the member's `path`. `LocalizedMembers` adds it to the contracts of
  the save, action and settings bodies, and to the MCP tools' payloads.
- **Startup refuses** an anchor whose name does not end in `1`, a group whose name is empty or ends in
  a digit, twins of another type, length or collation, `[PreserveWhitespace]` on a slot, a property,
  navigation or child collection with a group's name, and a `[DisplayNameSource]` that names one slot.
- **Excel import**: a header in a language the tenant does not have is ignored with a warning. It
  never fills another language's slot.
- **The scripts cannot see**: anonymous objects in seeds, JSON a test builds with an indexer, wire
  names built from a member's text, and rows read by ordinal. These were changed by hand in
  `RoleConfiguration`, `UserConfiguration`, `SettingsConfiguration`, `MeEnvelope`, the client's test
  models and about 60 test files.
- **`NumberedMetadata` is gone.** Its tests run over the real model. The few that need a model with an
  odd shape use `EntityMetadataCopies`.
- **The last lines the sweep left**, in suites that do not run here, were read one by one. Four were
  wrong: a conflict row in `DataBatchTests`, a header in `ReportExportTests`, a saved row in
  `EndpointTests` and two selectors in `dashboard-journeys.spec.ts`. The ledger now holds a verdict
  for every line, so a line that is new after a merge stands out.

### PC-F302

- **The recording** moved, byte for byte, to
  `client/projects/module/tellma-module-gl/testing/fixtures/gl-entities.json`. `tmGlRecording()`
  exposes it, with the names it replaces: `test.Center` and `test.CenterType`.
- **The kit** takes `tmTestEntities({ recordings: [...] })` and names no pack. With no argument it
  returns what it did.
- **Conflicts** are errors that name the item: a duplicate summary, entity or enum name, a shared
  route segment, or a replaced name the model lacks. Names and segments compare ignoring case, as the
  entity registry reads them.
- **Keeping it out of the runtime**: `staticGraphExcludes` in the pack's `package.json`, checked by
  `size:check`, and a lint rule for `projects/module/**`, with a test.
- **ARCHITECTURE.md** gained the rule that a pack owns its reusable fixtures, in an optional
  `testing` entry point. The kit's and the pack's own entries were updated to match.

### Examine hardest

- `ImportPaths.SlotOf` and its two callers: the only place where stage 1 changes a condition and not
  just a name.
- `ReportPath.Resolve`: the group is now found before the scalar.
- `ExportPlanner`'s requested reference key: the group's name resolves to the first slot.
- The conflict rules in `tm-test-entities.ts`.

### Tests that fail here under load, on the base code too

The machine ran three other slots throughout, and the full `ng test core` never came out clean. No
failing spec is one this change edits.

- Four full runs failed 17, 27, 2 and 8 of 4,999 tests, almost all at a 4 s or 15 s limit. The last
  two were on the final code.
- In the third run 4,997 passed. The files of the other two, `tm-report-studio.spec.ts` and
  `tm-user-details.spec.ts`, then passed by themselves, 106 of 106. So every test has passed on the
  final code, but never all in one run. CI has to show that.
- The 14 files that failed in the second run were run again by themselves, on this code and on
  0ba9ad665: 11 failures here, 13 on the base. Ten of the 11 also fail on the base.
- The eleventh is `tm-session-flows.spec.ts`, "answers with the drafts service once it exists". It
  expects `busy: false`. Alone it passes on both trees, three times out of three. If the
  `@tellma/core/drafts` import is slowed by 2.5 s, it fails on the base code with the same
  `busy: true`. The likely source is the recents' preference write, which starts after a 2 s dwell.
  The test is not changed here.

### Local checks, on the final code

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx --no-incremental` | 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` | 0 of 4,061 files |
| `Tellma.Core.Tests` | 7,593 passed, 2 skipped |
| `Tellma.Core.Abstractions.Tests`, `Tellma.Core.Mcp.Tests` | 1,068 and 103 passed |
| `lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | pass |
| `lint:test`, `ng test module-gl`, `ng test core-testing` | 619, 12 and 95 passed |
| Acme client units | 42 passed |
| Acme Release budget build | pass: initialJs 243.96, searchRoute 120.88, detailsRoute 92.71, corePrimaryFirstFrame 55.94; no file holds the recording |
| `ng test core` | see above |

### Open risks

- The client side of `rename.mjs`, and `regenerate.mjs`, have not run for real.
- `LabelProvider` gives the group's own name a label with no language suffix once the names differ.
  Today it adds the first language's. `DisplayColumns` strips a suffix if there is one, so both work.
  The header of a report's unlabelled `Name` column loses the suffix too, which is right: its cells
  follow the reader's language.
- A server message about slot 2 names its field without the language once the argument is the group.
  The path still says which slot.

### New estimate for stages 2 to 6

Agent hours, as the design counts them: touched-area builds and tests included, reviews and CI not.
Only the server rename is measured (about 25 minutes); the rest is judgement.

| Stage | Design | Now | Why |
|---|---|---|---|
| 2 | 6 | 6.5 | The server rename is mechanical, and the production lines are reviewed. 2,545 test lines are not, and the client side has not run |
| 3 | 3.5 | 3.5 | Nothing learnt |
| 4 | 2.5 | 2 | The select plan's key is done |
| 5 | 1.5 | 1 | `ImportPaths`, `ExportPlanner` and the headers already tell the group from the slot |
| 6 | 1.5 | 2 | Four vector files are maintained by hand |
| Labels (`label1` to `label3`) | 1.5, not in the total | 1.5 | Approved since |
| Total | 15, or 16.5 with labels | 16.5 | |

## Review 1

### Findings

Server part (stage 0's scripts, `bce9e6483`, and the .NET part of PC-F302). Review by reading only: nothing was built or run except `sweep.mjs` in its listing mode.

**R1-S1 (major): A text in an exported pivot is still matched by "group name is slot 1", and the notes misdescribe the site.**
- **Where.** `src/core/Tellma.Core/Reports/ReportLayout.Pivot.cs:465-487` (`TwinText`). It takes the last segment of the column's path (`name`) as slot 1's JSON key and adds `2` and `3` for the others. The keys are really the slots' property names (`CubeDisplay(null, text.Twins, ...)`, `ReportCompiler.Planner.cs:457`).
- **Scenario.** After stage 2 the path stays `CreatedBy.Name` and the display row is `{"name1":"Riyadh","name2":"..."}`. `name1` matches nothing, so slot 1 is null.
- **Effect.** Silent wrong data in the Excel export and the MCP Markdown of a pivot. `Twin` (`ReportLayout.cs:328`) falls to the first slot with a value, so a slot-1 reader sees the second language's text. A slot-2 reader whose slot is empty loses the fallback to slot 1. In a one-language tenant an attribute's cell is blank, since only `MemberText` falls back to the key.
- **Not caught.** The design lists line 478, but the notes ("Where the design was wrong", point 7) call it a `nameof(X.Title) + slot` concatenation that yields `Title12`. It is not: it has no `nameof`, so neither the compiler, `rename.mjs`'s review list nor `sweep.mjs` reports it. I found no test that lays out a multilingual text in a pivot.
- **Fix.** Do it in stage 1: resolve the slots' names from the model's group and read those keys. Correct point 7. Add a layout test with a text dimension and a text attribute at slots 1 and 2, over a numbered model.

**R1-S2 (major): The slash label of a report's column looks a group up as a property. No list names this site.**
- **Where.** `src/core/Tellma.Core/Reports/ReportLayout.cs:283-284` (`SlashLabel`): `owner.Properties.FirstOrDefault(name == segment)`, else the raw segment.
- **Scenario.** After stage 2 a column with `path: "Customer.Name"` and no label finds no property `Name`.
- **Effect.** The header becomes the raw word `Name`, whatever the reader's language, in every report export and in the MCP output. An Arabic workbook silently gets an English header. This is the same lookup `ReportPath.Resolve` and `DisplayColumns.Resolve` were changed for.
- **Not caught.** It is absent from the design, the notes and the sweep. The report export tests I read give their columns a `label` or use ordinary properties.
- **Fix.** Look for the group by name first (ignoring case, as here) and label it with `PropertyLabel(owner.ClrType, group.Name)`, which prints the same text as today. Add a test for an unlabelled multilingual path over a numbered model.

**R1-S3 (major): `sweep.mjs` does not see lower-case wire names in C#, so it reports "settled" over places that stage 2 breaks silently.**
- **Where.** `sweep.mjs`, `wordsOf`: `.cs` files are read with `WORD` (`Name`, `Title`, ...), while only TypeScript and JSON get `KEY`, which adds `"name"`, `"title"`, `"description"` and `"label"`. The script's header claims it covers JSON the compiler cannot check, and the notes say the production sources are reviewed.
- **Missed in production code:**
  - `src/core/Tellma.Core.AspNetCore/Bff/BffEndpoints.cs:278`: `writer.WriteString("name", tenant.Name)` beside `name2` and `name3`. The tenant's name is to be numbered (D-597 (2)). `rename.mjs` changes `tenant.Name` and leaves the key, so the server sends `name` to a client that reads `name1`. The test beside it (`BffEndpointTests.cs:475`) pins the same literal, is not swept either, and stays green.
  - `src/core/Tellma.Core/Reports/ReportValidator.Run.cs:1028`: the pointers `/label`, `/label2`, `/label3`. After `label1` (D-597 (3)) the error points at a member that does not exist.
  - `src/core/Tellma.Core/Reports/ReportDocumentSchema.cs:203`: `property.Name is "label" or ...`. `label1` would lose its `maxLength`; `ReportDocumentSchemaTests` should catch this one.
- **In the tests** many request bodies are built as `["name"] = ...`, for example `AcmeDeployment.cs:245`, `RoundTripBudgetTests.cs` and Acme's `SampleDataTests.cs:670`. The "about 2,650 lines" left for stage 2 leaves them out.
- **Fix.** Read `.cs` strings with `KEY`, allowing for escaped and doubled quotes, review the new lines, and correct the count and estimate in the notes.

**R1-S4 (minor): More stage 2 sites are missing from the hand list. The compiler and the scripts are silent about all of them.**
- The seeds in `RoleConfiguration.cs:36`, `UserConfiguration.cs:80` and `SettingsConfiguration.cs:62` set `Name = ...` on an anonymous object given to `HasData`. This compiles after the rename, is not a string, and is not on `rename.mjs`'s review list. EF should refuse a seed with no `Name1`; running it is the only proof.
- `LocalizedText.ResolveGroup` (`LocalizedText.cs:95-112`) reads the group's name as slot 1's property. `ShareCommands.cs:498` now passes it the group's name, so it must learn `Name1` in the same commit as the rename, or sharing a named record throws at run time.
- `HeaderCandidates`: the notes mention the group's bare name as a technical header. The two reference forms, `<Navigation>.<Group>` and `<label> / <Group>` (lines 128-129), are lost in the same way, and such a header would then import as an unknown column.
- **Fix.** Add these to the notes' stage 2 list.

**R1-S5 (minor): Six of the eleven changed source files have no test that fails if the change is undone.**
- **Where.** `NumberedSlotsTests` covers `LabelProvider`, `ImportPaths`, `HeaderCandidates`, `ExportPlanner` and `DisplayColumns`. Nothing reads a numbered model through `ReportPath`, `EntityMetadataBuilder` (natural key and display-name source), `ClientEntityModel`, `ConventionalStringKeys`, `ShareCommands` or `EntityDescriber`.
- **Effect.** The existing suites cannot tell the two names apart, as the notes say, so these rest on reading alone. `ReportPath.Resolve` matters most, because its lookup order changed. The notes' "each side has a model whose first slot is numbered" reads as wider cover than there is.
- **Also.** `A_display_export_shows_the_group_by_its_name` pairs numbered metadata with the un-numbered query schema, so it cannot show that `Name1` resolves there.
- **Fix.** Test `ReportPath.Resolve` for `Name`, `Name1` and `Name2` over a numbered schema now. State in the notes that the rest are first exercised by stage 2.

**R1-S6 (minor): `rename.mjs` writes to any path a diagnostic names.**
- **Where.** `diagnosticsOf` turns the compiler's path into one relative to the root, and `fix` reads and writes it with no check. A path outside the root becomes `../...`, and generated files under `obj/` and `Migrations/`, which `scan` leaves out, are accepted too.
- **Scenario.** It needs a compile item from outside the scanned set that reads a renamed member, so it is unlikely. The brief asks that the scripts cannot leave their scope.
- **Fix.** In `fix`, put a diagnostic whose path is not in `sources.declared` (or the client's templates) in `left`, so it is printed instead of edited.

**R1-S7 (minor): Nothing yet shows that the integration suites pass on this code.**
- **Where.** The notes list unit suites only. The change touches import, export, reports and sharing, whose integration tests are the ones that would show a changed statement or message. The only CI run on `pc/PC-ML01` (50960579789) was skipped.
- **Fix.** Integrate only on a full green run of this head.

**Checked and found right.** Today every group's name equals its first slot's property, and under that condition:
- `ImportPaths.SlotOf`: `byGroup` is true exactly where `slot == 1` was, so each path and language resolves as before.
- `ReportPath.Resolve`: navigations still come first; the group is matched ignoring case, as the property was; the first slot is in every shape. No existing path resolves differently.
- `ExportPlanner`: the requested reference key and the natural key kept in a subset pick the same property and column.
- `EntityMetadataBuilder`, `ConventionalStringKeys` and `ClientEntityModel` give the same keys, order and labels.
- No golden, fixture or API report changed in `bce9e6483`. `gl-entities.json` moved byte for byte, and `ClientEntityFixturesTests` reads it at the new path.
- `regenerate.mjs` finds the snapshots in their nested `Migrations` folders and names every suite that records goldens. The files are LF and need Node 24, which the repo requires. I found no Windows or Linux path fault by reading.

### Responses

- **R1-S1: fixed.** `ReportLayout.Pivot.cs` takes the slots' names from the model's group and reads
  those keys. `ReportLayoutSlotsTests` lays out a text dimension and a text attribute at slots 1 and 2,
  over the model as it is and over a numbered one. Point 7 is corrected.
- **R1-S2: fixed.** The header looks for the group first. It also has to follow one-to-one sibling
  navigations, as the property lookup did, and a test covers that. One correction: it prints the same
  text as today only while the two names are equal. In stage 2 the "(E)" goes; see "Open risks".
- **R1-S3: fixed.** The sweep reads the four spellings, and your examples and the client reviewer's
  are its test cases. The run over the whole tree lost no line and added about 400. I read all of them
  in production code. New ones to change: `BffEndpoints.cs:278`, and 17 in the client. Of your three,
  the validator's pointers and the schema's names now come from `MultilingualSlots`.
- **R1-S4: done.** `HeaderCandidates` is fixed now, both reference forms included. `LocalizedText`
  goes through `MultilingualSlots`, so `ShareCommands` and it change together. The seeds are on the
  list, now under "Stage 2: by hand".
- **R1-S5: done as far as a copy of the metadata reaches.** `ReportPath` and `ConventionalStringKeys`
  are tested, and the display export runs over a numbered query schema. The notes name the four files
  stage 2 exercises first.
- **R1-S6: fixed.** `rename.mjs` stops, before it writes that round, when a diagnostic names a file it
  did not scan. Tested in `words.test.mjs`.
- **R1-S7:** for CI, at integration.

## Review 1, client part (Reviewer 1)

Range `0ba9ad665..5d5b60a87`: the client commit `aec77bf13` and PC-F302 `32531eee4`.
Counts: **0 blocking, 3 major, 4 minor**.

`core/` below is `client/projects/core/tellma-core/`.

The places stage 1 changed are changed the right way round, and I found no difference in today's
behaviour. The findings are about places it missed. R1-C1 to R1-C6 do nothing wrong today; the rank
is what stage 2 or 3 would do there. Everything here comes from reading. The one thing I ran is the
sweep in its listing mode, which writes nothing.

### Major

**R1-C1 (major). Validation messages would name a slot-1 field "Name1", in every language.**
`core/src/l10n/tm-server-text.ts:86-89, 136-139`

- `error()` turns `arguments.property` into the label key `<Schema>_<Entity>_<Property>`, and shows
  the raw property when no pack holds the key.
- The server sends the physical name in that argument (`SaveRun.cs:433, 442`,
  `PersistFailures.cs:176`, `AttributeWalker.cs:93`). `ProblemRenderer` uses the label only inside
  its own `message`; it returns `error.Arguments` unchanged.
- Label keys exist for the group only (`Acme_Customer_Name`), and the design keeps them so.
- Failure: in stage 2 a customer saved without a name answers `property: "Name1"`. The key
  `Acme_Customer_Name1` does not exist, so the message names the field "Name1", in English and
  Arabic alike. The client prefers its own rendering, so the server's correct `message` is not shown.
- Slot 2 already does this today (`Name2`). Stage 2 extends it to the commonest slot.
- Neither the compiler nor the sweep reports it, and neither the notes nor the design lists it.
- Fix: resolve a slot to its group's label. This file is in the `@tellma/core` primary, which is at
  57.48 of 57.5 KB, so a client lookup may not fit; CI has to measure it. The alternative is a server
  argument that already names the group. That changes the wire, so it belongs in stage 2. Either way,
  put it on the stage 2 list now, with a test for slots 1 and 2.

**R1-C2 (major). The report studio and the dashboards build slot names as "no suffix, 2, 3".**

| Place | What it does |
|---|---|
| `core/report-studio/src/tm-studio-state.ts:64, 269` | Defines `suffix` as `''`, `'2'`, `'3'`; the source of the rows below, except the checks and the dashboard |
| `core/report-studio/src/tm-studio-definition.ts:88, 93` | Reads and writes `'title' + slot.suffix`, `'description' + slot.suffix` |
| `core/report-studio/src/tm-report-studio.ts:791-794` | Prefixes a clone's titles with "Copy of" |
| `core/report-studio/src/tm-studio-checks.ts:902-909` | Its own `suffix`; registers the fields server errors land on |
| `core/report-studio/src/tm-studio-item-editor.ts:570, 595, 663, 686-687` | Item labels |
| `core/report-studio/src/tm-studio-parameters.ts:337, 358` | Parameter labels |
| `core/dashboards/src/tm-dashboard-model.ts:68` (callers 104-105) | Reads `[name, name2, name3]` from a JSON row |

- Failure in stage 2, for the report's own `title` and `description` and the dashboard's texts: the
  model is an untyped `TmJsonObject`, so everything compiles. The studio shows an empty primary title
  for a saved report, a clone loses "Copy of", and a save sends `title`, which the server refuses with
  400. Dashboard tiles silently lose their slot-1 title and description.
- The item and parameter labels need the same decision: check whether those JSON members are renamed
  too, and change them together with the server.
- The sweep lists only some of these: the two definition lines, checks 904-905, item editor 686 and
  the dashboard's callers. Its `--fix` is wrong there: `'title' + slot.suffix` becomes
  `'title1' + slot.suffix`, which is `title12` for slot 2.
- The notes' "Stage 2 sites missing from the hand list" names none of them.
- Fix: put all of them on the hand list, marked "do not auto-fix". In stage 2 make the suffix
  `String(slot)` for every slot, from one shared helper that the checks and the dashboard also use.

**R1-C3 (major). Two queries name slot 1 where the sweep cannot see it.**

- `core/dashboards/src/tm-dashboard-gallery.ts:252`: `` `Id,Title${params.slot > 1 ? … : ''}` ``.
  The sweep's pattern skips a bare name followed by `${`, and running it confirmed the line is absent.
  - Stage 2: `Title` no longer resolves, so every gallery load is refused with 400.
  - Stage 3: `Title` resolves again as the localized field, but `tmRowsToObjects` finds no property
    of that name, so the gallery's titles come back blank with no error.
- `core/reports/src/tm-report-drill.ts:147`: the fallback `` [path, `${path}2`, `${path}3`] `` for a
  Text column whose path does not resolve. Also absent from the sweep's output.
  - Stage 2: the drilled list's filter names a missing property and is refused.
  - Stage 3: `Name` is the reader's localized text, compared with slot 1's value. A reader in the
    second language drills into the wrong rows, or none, with no error.
  - The drill specs always give text paths their slots, so I saw none that covers this fallback.
- Fix: add both to the hand list (`Id,Title1`, `` `${path}1` ``), add a spec for the drill fallback,
  and make the sweep report a bare slot-1 name directly before `${`, and `` `${x}2` `` with
  `` `${x}3` ``. The second pattern also catches the dashboard line in R1-C2.

### Minor

**R1-C4 (minor). An undeclared search page would show a multilingual natural key twice.**
`core/search/src/tm-search-model.ts:353-372` and `:493-501`

- Both compare `displayName.source` (the group's name) with `naturalKeys` (physical names) as strings.
- Failure in stage 2: `Name` and `Name1` differ. In a one-language tenant the default columns include
  two columns labelled "Name", and a default tile's subtitle repeats its title.
- In the recorded metadata only `core.Role` has such keys. It declares its columns, and its subtitle
  is `Code`, so today this reaches only a distribution's own entity.
- Fix: compare by the property's `multilingual.group`, as `inName` in `tm-entity-pickers.ts` does.
  This changes nothing today, so it fits stage 1.

**R1-C5 (minor). Clicking an error on a slot-1 cell of a child grid would no longer focus the cell.**
`core/details/src/tm-child-grid-view.ts:431-437`

- `#keyOf` compares the problem's physical member name with `plan.key`, which is the group's name.
- Failure in stage 2: an error at `Lines[0].Description1` matches no column, so the summary scrolls to
  the row but focuses no cell. Slot 2 already behaves so today. No shipped child grid has a
  multilingual column.
- Fix: also match any slot's name when `end.kind === 'text'`.

**R1-C6 (minor). The numbered test fixture is not what stage 2 will emit.**
`core/src/entity/tm-entity.testing.util.ts:159-172`

- `tmNumberedSlots` numbers `properties` and `relatedSelect`. It leaves `naturalKeys`, `searchable`
  and `prefixSearchable` with the old names, although the server emits physical names there too
  (`ClientEntityModel.cs:211-223`).
- Failure: a spec run over this fixture passes where the real stage 2 chunk would not. It hides R1-C4.
- Fix: number those three lists as well, and add search-model cases over the fixture.

**R1-C7 (minor). PC-F302: a distribution's runtime code can still import the testing entry point.**
`client/eslint.config.mjs` (`TESTING_RESTRICTION`), `core-tools/src/eslint/index.ts:181-187`,
`client/projects/core/tellma-core-testing/README.md:115`

- The lint rule covers `projects/module/**` only. The preset distributions use restricts only the
  Lucide index, so a runtime file in Acme can import `@tellma/module-gl/testing` unrefused.
- `no-restricted-imports` and `staticGraphExcludes` both look at static imports only, so a dynamic
  `import()` in a pack's runtime file passes both.
- The owner asked that the entry point have no way into a runtime bundle, and the README says "a lint
  rule refuses the import outside tests". The cost of a slip is small, about 2 KB of recorded metadata.
- Fix: add the restriction to the distribution preset, exempting `*.spec.ts` and `*.testing.util.ts`;
  refuse the dynamic form too (`no-restricted-syntax` on `ImportExpression`); test both. Otherwise
  narrow the README sentence.

### Checked and sound

- **Changed the right way round:** `tm-entity-model.ts` (`resolve`), `tm-select-plan.ts:542`,
  `tm-path-tree.ts`, `tm-entity-checks.ts`. Leaving `property()` and `#jsonPath` without an alias is
  right, for the reason the notes give.
- **Already right through the metadata:** `tm-display-names.ts:127-137`, `tm-entity-pickers.ts`,
  `tm-details-picker-page.ts`, `tm-grid-column-for.ts`, `tm-filter.ts:208`, `tm-child-files-body.ts`,
  `tm-report-pivot.ts:230`, `tm-search-host.ts:1731`.
- **Behaviour today:** the only client goldens in the diff are the API report changes PC-F302 needs
  (`core-testing.api.md`, the new `module-gl.testing.api.md`). I found no changed test that hides a
  difference: the kit's GL assertions moved to `tm-gl-recording.spec.ts`. R1-C6 hides a future one.
- **PC-F302, the owner's six points:** five hold by reading.
  - Replacement is explicit (`replaces`), and an unknown replaced name is an error.
  - Duplicate entities, enums and route segments each have a clear error and a test.
  - The server's order is kept.
  - Each call returns a fresh mutable copy, and `tmTestEntities()` with no argument is unchanged.
  - The backend test reads the moved JSON, which is byte-identical (blob `2c13f4b9` on both sides).
  - The sixth, no way into a runtime bundle, holds for static imports within the packs only (R1-C7).
- **Ceilings:** no cap is raised; the only new line is the entry point's own 2 KB.

### Not checked

- No build, test, lint or size run (D-424). The stage 2 and 3 failures above are traced through the
  code, not reproduced.
- The full CI gate has not run on this head: its only CI run (50960579789) was skipped.
- Not read: `rename.mjs` beyond its list of handled codes, the spec sections the design cites, and
  the server commit except where a client finding depends on it.

### Responses

- **R1-C1: ruled, on the list.** From stage 2 the server's `property` names the group. No client code.
- **R1-C2: fixed.** `ɵtmSlotName` in `@tellma/core/private` names every slot in your table, the item
  and parameter labels included. The suffix is gone from the studio's state. The wider sweep found two
  more, now through it as well: the studio's preview title (`tm-studio-state.ts:350`) and the report
  page's description (`tm-report-page-body.ts:394`). A new studio test writes the title, the
  description, and an item's, a table's and a parameter's label in two languages.
- **R1-C3: fixed, neither is on the list.** Both go through the helper, so stage 2 asks for `Id,Title1`
  without another edit. New specs: the drill's fallback, and the gallery read by an Arabic user.
- **R1-C4: fixed**, by the group, as `inName` does. Tested over the recorded and the numbered model.
- **R1-C5: fixed**, for every slot, as proposed. Tested over both models. **This changes behaviour
  today, for slot 2 and 3:** clicking such an error in a child grid now focuses its cell, where it only
  scrolled to the row. No shipped child grid has a multilingual column, so no page shows it yet.
- **R1-C6: fixed.** The fixture numbers the three lists.
- **R1-C7: fixed.** The distribution preset refuses test code, imported or loaded with `import()`,
  outside `*.spec.ts` and `*.testing.util.ts`. The packs' rule refuses the dynamic form too. Both read
  one constant, and both are tested. Acme has no file it newly refuses. The constant is exported, so
  `api/core-tools.eslint.api.md` gains it: the only golden this round changes.
- **Found while fixing:** the header of a role's members would fall back to the English word `Name` in
  stage 2. It is on the list, with a test added now.

### Local checks, review 1 fixes

| Check | Result |
|---|---|
| Solution build | succeeded, 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` | 0 of 4,065 files |
| Core.Tests / Core.Abstractions.Tests / Core.Mcp.Tests | 7,625 (2 skipped) / 1,072 / 103, no failures |
| `ng test core`, 16 touched spec files | 497 of 501. The other 4 timed out waiting for a first load, with a library build beside them; their 4 files, run alone, pass 159 of 159 |
| Client `lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check` | pass |
| Client `api:check` | pass, after approving the one new export |
| Client `lint:test` | 620 of 620. An earlier run failed to load `lucide-icon-paths.spec.mts`: it lists every `package.json` while another spec adds and removes a fixture's. Neither spec is touched here |
| The scripts' own tests | 31 of 31 |
| Acme client lint, units, Release build | pass, 42 of 42, 0 budget errors or warnings |

**Sizes.** No ceiling moved. The gallery chunk went over at first (3.08 of 3.05). I made its own code
shorter, with no change to what it shows, and it measures 3.05. These have almost nothing left for
stage 2: the gallery 3.05 of 3.05, the item editor 5.04 of 5.05, the definition 11.14 of 11.15, the
studio 12.49 of 12.5, and Acme's `initialJs` 243.95 of a 244 warning line.

PC-F303 is not in this commit. It needs PC-FB46's code, which comes with the integration merge.
(Done after that merge, in `1afd84fe4`.)

## Review 2

Range `0ba9ad665..9c3bbd130`; every citation is at `9c3bbd130`. I read from git only and ran nothing, so
each failure below is traced by reading, not observed.

**Counts: 0 blocking, 4 major, 3 minor.** I found no change to today's behaviour beyond the accepted
R1-C5. All four major findings are about stage 2: places that would go wrong with no compiler error, no
sweep line and no hand-list row.

Short paths: `core/` is `client/projects/core/tellma-core/`, `Tellma.Core/` is `src/core/Tellma.Core/`,
and `tools/` is `plans/platform-core/tools/numbered-slots/`.

### Major

**R2-1 (major). The gallery fix of R1-C3 covers the select, not the order.**

- `core/dashboards/src/tm-dashboard-gallery.ts:254`:
  `const body = { select, …, orderBy: 'Title', take: TAKE };`. The body goes to `reports/query` as it is.
  Line 253 builds the select with `ɵtmSlotName`; the order does not use it.
- **Failure.** In stage 2 `Title` is an unknown property, so every load of the gallery's saved reports is
  refused with 400. That is the failure R1-C3 described. The response says "neither is on the list" and
  "stage 2 asks for `Id,Title1` without another edit", which is not enough.
- **How far it goes.** Stage 3's virtual `Title` makes the line valid again. As stages 2 to 6 integrate
  together, the harm is a broken stage 2, not a broken release. I rank it as Review 1 ranked R1-C3.
- **Why nothing reports it.** `tools/ledger.json:118` calls the line `logical`, with the note "The group's
  name, which the slots' helper or the metadata turns into the slot's". Nothing turns this one, but the
  sweep counts it as settled. The two gallery specs (`tm-dashboard-editor.spec.ts:611, 637`) assert only
  `.select`.
- I looked for others: this is the only raw query order in the client. The remaining `orderBy: 'Name'` and
  `'Title'` are declarations that go through the metadata.
- **Fix.** `orderBy: ɵtmSlotName('Title', 1)`; correct the ledger entry; assert the whole body in both specs.
  The notes give the gallery chunk as 3.05 of 3.05, so even this small edit may need bytes found elsewhere.
  Naming slot 1 once in a constant, for the select and the order, costs least.

**R2-2 (major). A widget added in stage 2 has no first-language title or description field.**

- `core/dashboards/src/tm-dashboard-editor.ts:1392-1409` builds the new row as a `TmJsonObject` literal
  with unquoted keys: `title: null` (1397) and `description: null` (1400), each beside its `2` and `3`.
- **Failure.** After stage 2 the row holds `title` and `description`, not `title1` and `description1`.
  `tm-widget-dialog.ts:269-275` shows a control only when `property.json in this.#row()`. So the dialog of
  a widget just added offers languages 2 and 3 only, and in a one-language tenant no title or description
  at all, until the dashboard is saved and opened again. The save sends the stale members, which the server
  skips and only counts (`TellmaJson.cs:111`, `UnknownMembers.cs`).
- **Why nothing reports it.**
  - The type is an index signature, so the compiler accepts any key, and `rename.mjs` follows the compiler.
  - `tools/words.mjs` judges only text inside strings. An unquoted key is not even in the count of lines
    it says it does not judge.
  - The hand list has no row for it.
  - No spec looks at an added widget's title fields. The spec's own row (`tm-dashboard-editor.spec.ts:69`)
    repeats the literal.
- I searched the client's production code for other untyped literals with a group's unquoted key, and found
  none that means a slot.
- **Fix now, with no change today.** Build the six keys with `ɵtmSlotName`. Add a spec that adds a widget and
  expects one field per slot, over both models. Make the sweep report an unquoted `title:` or `name:` that
  stands beside `title2:` or `name2:`, or state this limit in the notes.

**R2-3 (major). The format versions of stored documents and wire tags are on no list.**

- The design's cache table says to bump the stored documents whose shape changes: "tenants, me, entity,
  inbox, assignments". The notes say "Stage 2: by hand" replaces the design's list, and it has no such row.
  Neither names the server's versions.
- The constants to raise:

  | Where | What |
  |---|---|
  | `core/src/state/store/tm-doc-formats.ts:22-32` | `tenants`, `me`, `'entity:'` |
  | `core/src/attention/tm-attention-documents.ts:108, 115` | `inbox`, `assignments`, whose users carry names |
  | `src/core/Tellma.Core.Abstractions/Caching/VersionTagWire.cs:35` | `MeFormatVersion` |
  | `src/core/Tellma.Core.Abstractions/Caching/CachedEntitySet.cs:26` | `FormatVersion` |

  Both server constants say in their own docs: raise it when the shape changes, "so every client refetches".
  `settings` needs no bump, because its names are an array.
- **Failure.** A browser holds `me@1` and `entity:acme.Currency@1` from before the change. The new build
  reads them, `name1` is undefined, and the user's name and the cached lists show blank or their fallback.
  The sync then compares the tags it holds with the server's, finds them equal and sends nothing, so it
  stays wrong until that data next changes.
- **Limit.** A tenant database created again from the new `Initial` migration gets new tags, so the lasting
  case needs a database kept in place. The first paint is wrong either way.
- **Why nothing reports it.** They are numbers, not names. `CacheContractTests.cs:69` and
  `tm-attention-documents.spec.ts:37-38` pin the old value, so they pass when the bump is forgotten.
- **Fix.** Add the row to the hand list with all these constants, and say that no test catches a miss.

**R2-4 (major). The hand-list row for the `property` argument misses three sites, and its test would too.**

- The ruling (R1-C1) is sound: with the group's name, `ProblemRenderer` and `tm-server-text.ts` both find
  the group's label. The row names `SaveRun.cs:433, 442`, `PersistFailures.cs:176` and
  `AttributeWalker.cs:93`. These also write a slot's name:
  - `Tellma.Core/Crud/Validation/AttributeWalker.cs:419`: the column's own maximum length. It writes
    `["property"] = Property` itself and does not go through line 93.
  - `Tellma.Core/Settings/SettingsPatchMerger.cs:438` (required) and `:469` (too long): they pass
    `nameof(TenantSettingsPatch.Name…)`.
- **Failure.** Someone types a role name that is too long, or empties the company's name in the settings.
  The client looks up a key such as `Core_Settings_Name1`, no pack holds it, and `labelKeyOf`'s caller falls
  back to the raw name. English and Arabic readers both see "Name1".
- **The named test.** It covers only "a required name left empty". It would pass with all three missed.
- **Fix.** Add the three sites to the row, and add to its test a name that is too long in slots 1 and 2,
  and an empty and a too-long company name in the settings.

### Minor

**R2-5 (minor). `rename.mjs` can exit 0 while a distribution's TypeScript does not compile.**

- `tools/rename.mjs:180` scans `distributions/*.ts`, but its TypeScript builds (`:467-478`) are `typecheck`
  and `build` in `client/`. `client/package.json:12` compiles the workspace's packages, its tools and
  `client/e2e`, and no distribution.
- **Failure.** Acme's client and its E2E project have their own tsconfigs, so an error there is neither
  fixed nor printed. The header (`:23`) says the script exits 1 while an error is left. One real site is
  `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/dashboard-journeys.spec.ts:327`, `stored.title`.
  I found none in Acme's client source.
- **Fix.** Add the two compiles to `BUILDS`, or say in the header and the hand list that they are run apart.

**R2-6 (minor). The hand list's `DisplayNameSource` row describes an older script.**

- `plans/platform-core/reviews/PC-ML01.md:122` says `rename.mjs` writes `nameof(Title1)` for `Dashboard.cs:37`,
  `Report.cs:37` and Acme's `Customer.cs:22`. By reading, `tools/rename.mjs:443` recognises
  `DisplayNameSource(` and writes the group as a string, which is what the row wants done by hand. That is
  also why its printed list leaves these lines out.
- **Failure.** None in the code. Whoever follows the row looks for a mistake that is not there, and may
  doubt the correct result.
- **Fix.** Say "the script writes the group; check it", and keep the goldens as the net.

**R2-7 (minor). In stage 2 the search convention takes in an ordinary `Name1`.**

- The ledger's replacements (`tools/ledger.json:362, 370`) for
  `Tellma.Core/Crud/Query/QuerySurfaces.cs:24` and `Tellma.Core/Crud/StackDescriptorBuilder.cs:684` are
  `["Name", "Name1", "Name2", "Name3", "Code"]`, matched by name.
- **Failure.** An entity whose own `Name1` is not multilingual, and which declares no searchable column,
  starts to be searched by it. Its results and its search cost change with no error.
- `Name2` and `Name3` have the same weakness today, so this widens an old gap.
- **Fix.** Take the slots from the entity's multilingual group `Name`, and match only `Name` and `Code` by name.

### Review 1's findings

| Finding | Verdict |
|---|---|
| R1-S1, R1-S2, R1-S4, R1-S6 | Hold. The new tests fail when the rule breaks |
| R1-S3 | Holds for quoted spellings. Unquoted keys: R2-2 |
| R1-S5 | Holds as stated: four files are first exercised in stage 2, and the notes say so |
| R1-S7 | Still open until CI runs at integration |
| R1-C1 | Ruling sound; list and test incomplete: R2-4 |
| R1-C2 | Holds for the studio and `tm-dashboard-model.ts`. The dashboard editor was missed: R2-2 |
| R1-C3 | The drill's fallback holds. The gallery is half done: R2-1 |
| R1-C4, R1-C5, R1-C6 | Hold |
| R1-C7 | Holds by reading |

By reading, I found no other hand-list row whose named test would pass on a miss. The `nameof` row names no
test, only "the suite each is in", so I could not judge it.

### Read and found sound

- **Server:** `MultilingualSlots`, `LocalizedText.ResolveGroup`, `ReportPath`, `ReportLayout` and its pivot,
  the metadata builder, `ActionArguments`, `HeaderCandidates` with `HeaderIndex.Merge`, `ClientEntityModel`,
  `EntityTypesWriter`, `EntityDescriber` (MCP), `SettingsPatchFields`, `ShareCommands`, the dashboard view
  and read-through, `AudienceResolver`, `UserService.Me`, and the seeds.
- **Client:** the child grid's `#keyOf`, `inDisplayName` in the search model, the drill, the studio, the select
  plan, the display names, the pickers, and the new lint block.
- **Types with a `…2` member:** on both sides, each is attributed, in the manifest, or ignored with a reason.
- **Files the sweep never opens** (`.txt`, `.md`, `.resx`): they hold recordings and README examples only.
- **Scripts:** I found no way for them to corrupt a file or edit one out of scope. `regenerate.mjs` puts the old
  migration back when the scaffold fails. Its list matches the suites that record goldens, except the client
  Queryex corpus. That one holds texts to lex, resolves no name, and fails `ClientCorpusTests` when stale.

### Not checked

- No build, test, lint or script was run, the sweep and rename scripts included. The notes' results are the
  author's. There is no CI result for this head.
- Whether a coded table with no root entity can give a pivot with text columns. `SlotKeys` then returns no keys.
- Whether a distribution that sets `no-restricted-syntax` itself loses the preset's new block, or the reverse.
- The fix round's client specs: read in part. PC-F302's recording and kit specs: not read again in depth.
- The 2,461 test lines the notes leave unreviewed. The ledger's `unrelated` entries: sampled only.
- Report definitions stored in an existing database, and any commit after `9c3bbd130`.

### Responses

- **R2-1: fixed.** One constant names slot 1 for the select and the order. Both specs assert the whole
  body. The ledger's entry is replaced. The chunk went over by about 10 bytes at first. I shortened its
  own code, and it measures 3.04 of 3.05: `choose()` closes the gallery in one place, both lists share
  one sort, and an empty search is an undefined member, which JSON leaves out as before.
- **R2-2: fixed, and it found one more.** The six keys come from the helper. The new spec adds a widget
  in tenants of one, two and three languages, and expects as many title and description fields, each
  with its member in the row. It is not run over the client's numbered model: until stage 2 the helper
  says `title` and that model says `title1`, so the two cannot agree today. In stage 2 the same spec
  runs over numbered metadata without an edit, and it fails if either side is missed.
  - The sweep now reports an unquoted slot-1 key beside its 2 or 3. Outside the tests that is four
    lines. Two were known: `tm-role-members.ts:356` and `tm-widget-report.ts:34`, whose whole new line
    the ledger now holds.
  - New: `tm-studio-item-editor.ts:585`, `labelOf({ ...term, label: undefined, … })`. The compiler does
    not check a literal that has a spread, so in stage 2 slot 1's placeholder would have been the label
    itself. Fixed now, without naming a slot.
  - New: the settings row in `tm-fake-settings-details.ts:46`, which `--fix` now changes.
- **R2-3: on the list, with a test now.** It was cheap. `stored-doc-shapes.mts` reads each stored
  document's TypeScript type to its scalars, and records them beside the client's format and the
  server's. The spec fails when a shape changes. `pnpm run doc-shapes:approve` refuses to record a new
  shape until its versions rise, and names them. I rehearsed stage 2 by numbering the slot type, then
  restored it: it refused `entity:` (both versions), `inbox` and `assignments`.
  - **Its limit.** Entity rows are free JSON to the client, so for `entity:`, `inbox` and `assignments`
    it sees only how a row names its texts. A change to an entity's other members still needs a person.
    `tree:` has no stored type yet.
- **R2-4: done.** The three sites are in the row, and its test is widened as you say. I searched `src/`
  again for every place that sets the argument. The rest name a foreign key, an email, a language, a
  calendar, a zone, digits, a decimal's precision, an import's value-type column, or the
  display name's prefix.
- **R2-5: fixed.** After the workspace, `rename.mjs` emits Acme's entity types again, compiles Acme's
  client with `ngc`, and then its E2E project. Without the emit, the client would compile over the old
  types and pass.
- **R2-6: corrected**, and the `nameof` row with it.
- **R2-7: fixed now.** Both places use one convention. Every shipped entity gives the same columns: the
  stack and findable goldens are unchanged. `SearchConventionTests` covers a plain model, a numbered one,
  and an ordinary `Name2`, which is no longer searched. No shipped entity has one.

## Integration of stages 0 and 1

- **The merge** of platform-core at 9faa8ddf8 was clean.
- **The merged batches** name no group by its first slot. The sweep finds no unreviewed production line
  on the merged tree. In the batches' own changes, only `SettingsService.Save.cs:373` reads a group's
  slots. It reads all three as columns, and its type is in `manifest.json`.
- **PC-F303** is in its own commit.

**Local checks, on the merged tree with the review 2 fixes.**

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx --no-incremental` | Build succeeded, 0 warnings, 0 errors |
| `dotnet format --verify-no-changes` | 0 of 4,083 files |
| `Tellma.Core.Tests` | 7,716 passed, 2 skipped |
| `Tellma.Core.Abstractions.Tests`, `Mcp.Tests`, `AspNetCore.Tests` | 1,078, 104 and 1,175 passed |
| `lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | pass |
| `lint:test` | 624 passed |
| `ng test core`, the 17 spec files this branch changes | 557 of 558 passed; see below |
| The scripts' own tests | 35 passed |
| Acme client lint, units, Release budget build | pass, 42 of 42, 0 budget errors or warnings |
| `rename.mjs`'s three Acme commands | exit 0 |

**The one failure.** The first test of `tm-report-studio.spec.ts` waits at most 4 s for the studio's
code to load. It failed in two of its four runs on the same code, and passed in the other two. The
earlier notes list the file among those that fail under load. My change there is in the item editor,
which that test does not open. CI has to show it green.

**Sizes.** No ceiling moved. Close to theirs: the gallery 3.04 of 3.05, the dashboard editor 12.19 of
12.2, the item editor 5.04 of 5.05, the definition 11.14 of 11.15, the studio 12.49 of 12.5, and Acme's
`initialJs` 243.95 of a 244 warning line, with `searchRoute` at 120.90 of 121.

**Not run here:** the integration, end-to-end and browser suites. They run in CI on this commit.

## Stage 2, review 1

Reviewed: `git diff fabe4b37 f3956a727` (497 files, +5566/-3402), read from git only. No build and no test was run.
**1 blocking, 1 major, 6 minor.**

### Findings

#### S2-1 (blocking): the Acme E2E helpers still save with the group's name, which the server now refuses

All under `distributions/acme/test/Tellma.Distro.Acme.E2E/`:

- `support/dashboards.ts:420` sends `Title: dashboard.title`, and `:428` sends `Title: widget.title ?? null`, to `dashboards/save`.
- `support/reports.ts:643` sends `Title: report.title` to `reports/save`.
- `specs/centers.spec.ts:92` sends `` Name: `E2E ${code}` `` to `centers/save`.
- `specs/dashboard-journeys.spec.ts:327` reads `stored.title`. `ReadDashboard` (`support/dashboards.ts:514`) declares `title`, but the wire now has `title1`.

**Failure.** Each save answers 400 `bad-request` (`localized-member`) where the helper expects 200. Even a null widget title is
refused. `stored.title` is `undefined`. Every spec that saves through the helpers fails: dashboard-axe, -feedback, -geometry, -hang,
-journeys and -widths, chart-rtl, home-transfer, pivot-rtl, pivot-sticky, refresh-scheduler, report-axe, -journeys and -keyboard,
warm-launch, and centers (by reading which specs call the helpers, not from a run).

**Why it was missed.** The bodies passed to `call()` are untyped, so `tsc` is silent. The sweep does not report an unquoted key with no
`2` or `3` beside it. The notes say the lines of the suites not run here were read one by one; these were not caught.

**Fix.** `Title1`, `Name1`, `title1`. Teach the sweep the unquoted key, or type the helpers' entities from the generated Acme types.
Two more in the same suite, which I do not expect to fail today:
- `support/dashboards.ts`, `DashboardParameterJson.label`: the server's record is strict and now has `label1`. I saw no caller that sends it.
- `specs/entity-access.spec.ts:32`, `RELATED_SELECT`: lacks `Parent.Name1`, so the check no longer covers slot 1.

#### S2-2 (major): a report document changed shape, but its format version is still 1

`src/core/Tellma.Core/Reports/ReportDocuments.cs:33` (`FormatVersion = 1`, compared at :63). Also `ReportDocument.cs:19`, the client's
`tm-report-document.ts:167`, `tm-studio-model.ts:325` and `tm-studio-state.ts:777`, and the seeds (`sales-by-center.json:2`, `AcmeReports.cs:51`,
`customer-sales.report.ts:21`).

Terms, choices and parameters went from `label` to `label1`. D-601 rules: "every stored document whose shape PC-ML01 changes goes up one
version; the specs follow its landing."

**Failure.** A stored version 1 document with a `label` passes the version check and is then refused as `Report.UnknownMember` at the
label. It should be `Report.FormatUnsupported`. An older build reading a new document has the same problem the other way round.

**Fix.** Raise it to 2 on the server, in the client's literal types, the seeds, the schema (it follows the constant) and the goldens; add
a test that version 1 is refused with `FormatUnsupported`. Spec 0033 §3.1 still shows `formatVersion: 1` beside `label1`, so it needs the edit.

**Needs a ruling.** Dashboard parameters (`DashboardParameter.cs:32`) changed the same way and have no version of their own to raise. An
old `ParametersJson` with `label` is refused by the strict record. If the orchestrator decides that nothing stored exists yet and version 1
stands, D-601 should say so.

#### S2-3 (minor): `settings/save` does not refuse `name`

`src/core/Tellma.Core.Abstractions/Settings/TenantSettingsPatch.cs:52` has no `[property: Multilingual]` on `Name1`; `MeSaveRequest.cs:32` has it.
`LocalizedMembers.Of(typeof(TenantSettingsPatch))` is therefore empty and `name` is counted as an unknown member and skipped.

**Failure.** `{"fields":["Name1"],"name":"X"}` answers "required" instead of naming the wrong member. `{"fields":["Name2"],"name2":"x","name":"y"}`
succeeds and drops `name` silently. Spec 0016 says a body that carries a group's name at any depth is 400. The notes say the settings body is
covered. No wrong value is ever written, hence minor.

**Fix.** Add the attribute, check what it changes in the emitted contracts, and add a test.

#### S2-4 (minor): an action's arguments read by `ActionRun` lose the reason and the path

`src/core/Tellma.Core/Crud/Actions/ActionRun.cs:185-198` turns `LocalizedMemberException` into a plain `BadRequestException(detail)`.

**Failure.** A caller that hands `ExecuteActionAsync` raw JSON (the MCP `act` path does) gets 400 without `reason: "localized-member"` and `path`,
unlike the HTTP routes. The message still names the member.

**Fix.** Catch it first and pass `reason` and `MemberPath` as the exception's arguments.

#### S2-5 (minor): the MCP tools report the wrong path for constructor-made records

`src/core/Tellma.Core.Mcp/Tools/ActionTool.cs:261-270` and `StackWriter.cs:134-141` use `exception.Path`, not `LocalizedMemberException.MemberPath`.
`MemberPath` exists because the serializer's path stops at the object when a constructor makes it.

**Failure.** The path is `input` where it should be `input.name`. I found no MCP test of the refusal.

**Fix.** Use `MemberPath` for this exception, and add one test each for a record write and an action.

#### S2-6 (minor): the Excel manifest and the spec disagree on the path of a multilingual column

`src/core/Tellma.Core/Excel/ExportPlanner.cs:417-418` and `:465` write the group's name with a language (`Name` + `ar`). Spec 0019 §5.3 and §8.3, as
edited in the spec round, say an editable file writes the numbered slot with its language (`Name2` + `ar`), "never as the group's name".
`ExportManifestTests.cs:52` and `ExportPlannerTests.cs:46` pin the old form.

**Failure.** None at import: both forms resolve to the language's slot. A file written now differs from the documented format.

**Fix.** Write the slot's name, or correct the spec. If it belongs to a later stage, say so in the notes.

#### S2-7 (minor): fake rows in two client specs still have no slot 1

`client/projects/core/tellma-core/search/src/tm-search-host-tree.spec.ts:56` and `tm-search-picker-page.spec.ts:91-93` hold `Name` beside `Name2`. The fake
answers `row[term] ?? null`, so a select of `Name1` returns null.

**Failure.** The specs still pass, but slot 1 is always blank in their trees, so a regression that shows or searches the wrong slot is hidden.

**Fix.** Rename the key, and the two fake searches that read `row['Name']`.

#### S2-8 (minor): comments still describe the slots as `Name`, `Name2`, `Name3`

- C#: `Localization/LocalizationContext.cs:35`, `Localization/LocalizedText.cs:14-15`, `Settings/MultilingualShape.cs:10`, `Settings/TenantSettings.cs:67`
  (all in `src/core/Tellma.Core.Abstractions`); `Api/RelatedEntitiesJsonConverter.cs:18` (`"name"` on a `core.User` row);
  `src/core/Tellma.Core/Data/Batches/ResultSetCursor.cs:142`, whose code reads `Name1`.
- TypeScript, in `client/projects/core/tellma-core`: `entity/src/tm-filter.ts:310`, `entity/src/tm-select-plan.ts:310`, `search/src/tm-search-read.ts:101`,
  `src/entity/tm-display-names.ts:376`, `src/entity/tm-select-plan-types.ts:67`, `src/reports/tm-report-result.ts:168`,
  `shell/src/tenantless/tm-tenant-names.ts:32`.

**Failure.** Published examples show selects and wire members that no longer exist.

**Fix.** Number slot 1 in each.

### Holds only once stage 3 lands

Not counted, since the notes say stages 2 to 6 integrate together. They break if stage 2 ships alone.

- The path picker in `fields` mode offers only the group (`tm-path-tree.ts` lists slots for `columns` alone), so it inserts `Name`, which no
  expression resolves yet.
- The MCP `select` description (`src/core/Tellma.Core.Mcp/Tools/RowTools.cs:156`) suggests `Code, Name, Parent.Name`.

### Checked and found right

- **Migrations.** All four sets were compared with the ones they replace, the rename taken out. The only differences are the renamed columns and
  indexes (`UX_Roles_Name1`, `IX_*_IsActive_Name1`), the table types' hashes and names, and the clean-up lists; in the catalog's, also the tool
  version (10.0.11 to 10.0.16) and a header line. Each snapshot equals its designer file. The filtered indexes on slots 2 and 3 and the
  catalog's `CK_Tenants_Names` stand. No trace of a hand edit, and no reference to an old migration id outside `plans/`.
- **Browser and cache versions.** `tenants`, `me`, `entity:`, `inbox`, `assignments`, `MeFormatVersion` and `CachedEntitySet` went up by one.
  `settings` rightly stayed, because its names are an array. A details draft is reconciled through its write contract's fingerprint.
- **The refusal** over HTTP: any depth, any case, a null value included. Types without slots keep their plain `Name`. Strict types keep their
  own refusal.
- **Metadata validation** of anchors, taken group names, collation and one-slot display names, with tests.
- **The `property` argument** names the group in the walker, save, persist failures, import and settings; the path keeps the slot.
- **Excel import.** A language wins over the slot named, and a language the tenant lacks is ignored with a warning (spec 0019 §8.2, D-601).
- **Over-reach.** Every `...1` member in `src` and Acme's source is a real slot or predates the change. Connector, identity and one-language
  names are untouched.
- **C# tests that build JSON.** I found no remaining group name on a multilingual entity. The `"name"` bodies left are plain models or action
  arguments; `"path": "Name"` in reports is the group, as intended.
- **AGENTS.md.** No added line in `src`, `client`, `distributions` or `test` names a PC id, `plans/` or `docs/`. One spec section is cited, in an
  inline comment, which is allowed.

### Not covered

- Nothing was built or run. The E2E failures in S2-1 are traced by reading.
- The mechanical hunks were classified by script, not read one by one. Leftovers in the client's spec files were only sampled.
- The regenerated goldens and `client/api` reports were not compared line by line.
- The seeds changed by hand in `RoleConfiguration`, `UserConfiguration` and `SettingsConfiguration` were checked only through the migrations.
- Bundle size ceilings, and `plans/platform-core/tools/numbered-slots` itself.

### Responses

All eight are fixed, in one commit of their own.

- **S2-1.** Fixed. The whole E2E project was read again for request bodies and rows built by hand, not only the five places: `Title1`, `Name1` and
  `title1`, `DashboardParameterJson.label1`, `Parent.Name1` in `RELATED_SELECT`, and one more, the suggestion list in `search-axe.spec.ts`, which
  gives column paths (`Name1`). The sweep now lists an unquoted key in the C# spelling (`Title: 'x'`) as well, with a test. That spelling is what
  made it miss these. It found 18 more such lines in the whole repository, none of them slot 1's.
- **S2-2.** Fixed as ruled. `ReportDocuments.FormatVersion` is 2, with the client's literal type, the studio, the seeds, the schema and the goldens. Version 1 with
  a `label` is refused as `Report.FormatUnsupported`, and so is version 3. The other stored documents, checked against the same rule: dashboard
  parameters stay without a version (the ruling); `LocalizedText` is an array and kept its shape; the Excel manifest stays at 1, because its
  reader takes the group's name and a slot's alike, before and after this change, and 0019 shows 1; the browser's stores went up in stage 2;
  a job's request is stored with column paths, which name what they named. Spec 0033 §3.1's example needs `formatVersion: 2`.
- **S2-3.** Fixed. `TenantSettingsPatch.Name1` is an anchor, so `name` is refused at its path. Tested beside `MeSaveRequest`.
- **S2-4.** Fixed. `LocalizedMemberException.ToBadRequest(payload)` makes the refusal with `reason` and the path below the payload's name, and every
  reader outside the web host's binding uses it. `ActionRun` answers `arguments.title`. Tested with raw JSON.
- **S2-5.** Fixed. `save` answers `entities[1].title`. An entity action's input is now read in the tool, as an API action's was, so both answer under
  `input`, which is the argument the caller sent, and not under the pipeline's `arguments`. A wrong type in an entity action's input is
  answered under `input` too. Tests: a record write over the protocol, and an action's input made by a constructor.
- **S2-6.** Fixed, the specs winning. A multilingual column is written as `Name2` with `ar`, and a reference in a multilingual key as `Role.Name2` with
  `ar`. The importer reads both forms, as before.
- **S2-7.** Fixed, with the two fake searches.
- **S2-8.** Fixed, and four more of the same: `LocalizedText.Names`, `MultilingualGroup`, `ActionArguments.SlotsOf` and `AcmeSampleDataStep`.

## Stages 3 to 5: implementer notes

Commits: `c573d1a62` (stage 3), the path picker's and `7d7e5a7e7` (stage 4), `c50db1972` (stage 5). Merges: `6cdf655c6` (the specs) and `9a9014bd3`
(PC-HT03 and PC-FB47).

### What decides the language, and what must not

- **One slot per batch.** `ContentSlots` is the only rule: the flow's localization scope, else the request, slot 1 with no reader. Queries, reports and the
  Excel codec take it from there. The codec's own rule, from the culture's name, is gone.
- **Access never reads the language.** A stored criterion is compiled as `LanguageNeutral`: reading `Name` is refused when a role is saved, and one
  that is in the database already grants nothing. A C# criterion is refused the same way.
- **What the caller wrote may.** The answer then says `localized`, and only then does the client read again on a language switch.

### Examine hardest

1. `LocalizedNameTests.A_caller_reads_exports_reports_and_deletes_the_same_rows_in_every_language`: whether an operation is missing from it.
2. `tm-report-host.ts`: the slot of a result is kept in a `WeakMap` by the result object. A result handed in by a caller that no host of the tab
   ran is taken as one of the language it arrives in.
3. `tm-search-host.ts` and `tm-search-return.ts`: an answer that lands after the switch, a prefilled answer and a remembered page, each read under
   the other slot.
4. `DisplayColumns.AddAnchor`: one term, `Name`, where it read two slots and folded them. A blank text in slot 2 would now show blank; every write
   stores a blank slot as null, the caller's own profile included, since `me/save` runs the save pipeline.

### Issue 72 item 40

The server followed `SearchKind` already. The cached picker search did for the match, but searched every natural key, declared searchable or not. It now
searches what the server does.

### The rename's changes to test assertions, read again

Three assertions in `Tellma.Core.Mcp.IntegrationTests` were renamed wrongly and failed: the write tools answer each record with one `name`, its display name in
the reader's language, which is no slot. They read `name` again. The other changed assertions (379 lines in tests, specs and browser flows that name a
numbered member) were listed again, to find one that is wrong and still passes:

- **28 negative ones** (absent, null, refused, not equal), which a wrong name could satisfy: read one by one. Each has the member on its model or row, or
  stands beside a positive assertion of the same member.
- **351 positive ones**: a server test's would fail, as Mcp's did. A client spec's could pass if its fake answer was renamed with it, so the shapes the client
  writes by hand were compared with the server's records: the membership (`BffEndpoints` writes `name1`), the settings, the reports' and dashboards'
  documents and results, and the coded reports. All agree.

Stage 2 had also dropped three cases of `ReportValidatorTests` that keep a bare `Name` an expression, and changed a fourth to `upper(Name1)`, since `Name` did not
resolve then. They are back as they were.

## Stages 3 to 5, review 1

Reviewed at `07f94cd43`, from git only: `c64fd45e3`, `5914b59c6`, `c573d1a62`, `63daf0459`, `7d7e5a7e7`, `c50db1972`, `07f94cd43`, and `f57a956f7`
(the stage 2 fixes). Nothing was built or run, so every failure below is traced by reading, not reproduced.

**0 blocking, 2 major, 4 minor.** All eight stage 2 findings are fixed.

I found no path by which a language switch changes the rows a grant admits, and none by which a header or a profile value reaches SQL text.

### Findings

#### S3-1 (major): a display export's `Name` column imports as slot 1, so one language's text overwrites another's

- `src/core/Tellma.Core/Excel/DisplayColumns.cs`, `AddAnchor`: the column's path is `Name`, with no language, and its cells hold the reader's text.
- `src/core/Tellma.Core/Excel/ImportMapper.cs:478-486`: the manifest's column is resolved by `ImportPaths.Resolve(..., "Name", language: null, ...)`.
- `src/core/Tellma.Core/Excel/ImportPaths.cs`, `Named` and `SlotOf`: a group's name with no language is slot 1, which is importable, so the status is `Mapped`.
- Nothing in the import reads the manifest's `Shape`. It is written (`ExcelManifest.cs:101`) and never used.

**Failure.** Tenant `en, ar`. An Arabic reader exports the grid (`Code`, `Name`), edits the file and imports it by `Code` in Update or Upsert mode. Every
row's `Name1` (English) is replaced by the Arabic text. The plan shows the column as mapped to `Name1`, with no error or warning. A
reference column such as `Parent.Name` is likewise looked up in `Name1` with Arabic text. Spec 0019 §5.3 says a display export fed back to the import yields
`ServerOwnedColumn` errors.

The mapping of a bare group name to slot 1 is older than this stage. The stage defines the column as the reader's text, and no test covers it.

**Fix.** When the manifest's `Shape` is `Display`, resolve a column whose last segment is a group's name, with no language, as `ServerOwned`. The path
alone is not enough, since §8.2 lets a hand-made file use `Name` for slot 1. Do not write the reader's language beside the
column instead: the cells hold fallbacks, which would then fill slot 2. Add a test that exports as the Arabic reader and imports the file.

#### S3-2 (major, needs a ruling): a paged list or summary ordered by `path: "Name"` or by a navigation is not read again after a switch

- `src/core/Tellma.Core/Reports/ReportCompiler.Planner.cs:709-768` (`OrderItems`, `NavigationOrder`, `Slot`): these order in SQL by the reader's slot.
- `src/core/Tellma.Core/Reports/ReportPlan.cs:71`: `Localized` looks only at localized fields in the discovery, so it stays false.
- `client/projects/core/tellma-core/reports/src/tm-report-table.ts`: the table does not sort. Only the pivot sorts again on a switch.

**Failure.** A list of 500 customers ordered by name, in English, on page 1. The user switches to Arabic: the rows keep the English order under Arabic
names. "Next" then reads page 2 of the Arabic order, so some customers show twice and others never. With `top: 50` the 50 rows shown are the
English reader's 50, not the ones a new Arabic run gives. A summary with no `orderBy` has the same problem, since it orders by its first key's displayed value.
The search page handles the same case by reading again under a text order.

The code follows spec 0033 §9.1 as written ("a `path` such as `Name` ... never sets it"), and
`ReportCompilerTests.A_plan_says_whether_an_expression_...` pins it. That reasoning holds for values and groups, but not for the order of a page or of a `top`.

**Fix.** Set `Localized` also when a list or a summary orders by a text or navigation term that has more than one admitted slot. To avoid needless runs, limit it to
results that are not whole (a skip, a capped or larger count, or a `top`) and have the table sort a whole one. Amend 0033 §9.1 and 0034.

#### S3-3 (minor): a role's members keep the old language's order after a switch

`src/core/Tellma.Core/Users/RoleService.cs`, `AddMembers`: the order went from `User.Name1` to `User.Name` (spec 0018 §4.3 asks for it). The details answer carries no
`localized`, and `client/projects/core/tellma-core/admin/src/roles/tm-role-members.ts` neither sorts nor reads again.

**Failure.** After a switch the names change and the order does not. In a role with more than 500 members, the 500 listed are still the old language's first 500.

**Fix.** Sort the rows by display name on the client, as the cached picker does. For a capped list, read the details again on a switch, or accept it in the spec.

#### S3-4 (minor): a switch during a report's argument run sends the new arguments with the old result's page

`client/projects/core/tellma-core/reports/src/tm-report-host.ts:1547-1561` calls `#again` (`:1647`), which sets the paging to `#shownPage()`, the held result's page.

**Failure.** A localized list is on page 3. The user commits another argument, which resets the paging to the first page, and switches language before the answer
lands. The held result is still the old one, so `#again` restarts the run with the new arguments and page 3's offset: the wrong page, or an empty
one. A click on "Next" that is still in flight is undone in the same way. `run()` shares this, but the switch now triggers it without the user asking for a refresh.

**Fix.** In the language effect, when a run is loading, leave the paging alone and only bump the generation. Add a spec for it.

#### S3-5 (minor): a page's `localized` ignores the platform's own clauses, which are allowed to read the name

- `src/core/Tellma.Core/Crud/Query/QueryPlanner.cs`, `PlannedQuery.Localized`: it reads only the discovery of the caller's clauses.
- `src/core/Tellma.Core/Crud/Checks/StackProjectionsCheck.cs`: it validates `DefaultOrderBy` and named filters with `neutral: false`, so they may read `Name`.
  A service's custom search may too.

**Failure.** A stack whose default order is `Name`, or whose named filter reads it, answers pages that depend on the language with no flag, so the client keeps the
old rows after a switch. No shipped stack does this. Reports do count the root's default order, so the two differ.

**Fix.** Include the default order, the named filters used and the custom search in the flag, or refuse a localized field there at startup.

#### S3-6 (minor): the language tests miss some operations, and one proves less than its name says

`test/core/Tellma.Core.IntegrationTests/Crud/LocalizedNameTests.cs`

- `A_caller_reads_exports_reports_and_deletes_the_same_rows_in_every_language` uses grants that name slots only. It would pass with the
  `LanguageNeutral` wrapper removed. Its deletes are two refusals: no row is deleted.
- `A_stored_grant_that_reads_the_name_in_the_readers_language_admits_no_reader` does guard the wrapper, but only through the query route.
- No test runs `DeleteByQueryAsync` with a filter that reads `Name` in two languages. It compiles the filter twice (`DeleteRun.Compile`, then the batch), so the two
  slots must agree, and it is the one destructive operation whose rows follow the language.
- Nothing covers a share, the agent tools or a background export in the second language.

**Fix.** Run the stored `Name` grant through get by id, export, report and delete as well. Add a delete by query on `Name` in each language that checks which rows went, and
a background export started in Arabic.

### The stage 2 findings, checked in `f57a956f7`

| Finding | State | What I checked |
|---|---|---|
| S2-1 | Fixed | `Title1`, `Name1`, `title1` and `label1` in the helpers and specs, `Parent.Name1` in `RELATED_SELECT`, and the sweep's rule with its test. A new search of the E2E project found no other request body with a group's name. Not run. |
| S2-2 | Fixed | The constant, client types, studio, seeds, schema and corpus are at 2. `format-version.json` pins version 1 as `Report.FormatUnsupported`. The spec examples still show 1 (0033 lines 275, 539 and 555, 0034 line 138), as the notes say. |
| S2-3 | Fixed | The attribute is there, with a test beside `MeSaveRequest`. |
| S2-4 | Fixed | `reason` and `arguments.title`, with a test on raw JSON. |
| S2-5 | Fixed | `MemberPath` is used in both tools. Tests cover `entities[1].title` and `input.name`. |
| S2-6 | Fixed | The slot and its language are written for columns and reference keys. The importer still reads both forms. |
| S2-7 | Fixed | Both specs and their fake searches. |
| S2-8 | Fixed | Every place listed, and four more. |

### Checked and found right

**Security**
- Every filtered access decision is built by `AccessComposition.Admitting`, inside `LanguageNeutral`. Owner filters, share filters and rebased targets sit under it.
- A role save refuses the field once per field, with `field` and `slots`. A stored grant that reads it admits nobody.
- The slot is an integer from 1 to 3 that picks a fixed column. The header is only matched against the offered languages.
- A localized path needs every admitted slot in the target's projection, whatever slot the reader has. A key set over a localized field is refused.

**The field**
- Slot 1 compiles to the bare column, so its index stays usable. Slots 2 and 3 compile to `COALESCE(Pn, P1)`, and a slot the tenant lacks reads slot 1.
- The same expression stands in the select, the grouping, the having and the order. Duplicate order terms are dropped by the reader's slot, and tie-breakers stay.
- Null as the only absence is safe for the writes I traced: the save pipeline stores an empty nullable text as null, `me/save` runs through it, `settings/save` does its own, and
  `[PreserveWhitespace]` on a slot is refused.

**Caches**
- The compiled statement's key and the report plan's key carry the slot. The binding and discovery caches hold nothing that depends on the language.
- A batch, its count and its capture read one slot.

**Client**
- Search page: an answer that lands after a switch is read again, and a remembered page or a typing anchor restores only under its own slot. A switch with no
  localized clause and no text order reads nothing. Children of a tree loaded for a replaced result are dropped.
- Report host: an old run cannot win over the later one, a failed run does not loop, and a result a page or a dashboard tile returns to keeps its slot.
- The path picker offers the group and every admitted slot in both modes.

**Excel**
- An editable file writes numbered slots with their languages, and the import puts each into its language's slot.
- Background exports and imports run in the language of the request that started them. A numbered slot is exported with no fallback.

**AGENTS.md**
- A search of the added lines in `src`, `client`, `distributions` and `test` found no PC id, no `plans/` or `docs/` path, and spec references only in inline comments.

### Not covered

- No build, test, script or browser run. The generated SQL was read in the goldens, and no execution plan was looked at.
- The merges between the commits, and `plans/platform-core/tools/numbered-slots` beyond the changed rule.
- A coded report whose own component fetches its data: the host does not run it again on a switch, and the specs I read do not say what should happen.
- The regenerated route, contract and API snapshots were not compared line by line, and the Arabic wording of the new messages was not reviewed.
- Writes outside the save pipeline (provisioning, sample data) were not all traced for a blank slot 2 or 3.
- The differential interpreter's change for localized fields was only skimmed.

### Responses

All six are fixed, in one commit after the merge of PC-FB48.

- **S3-1.** `ImportMapper` reads the manifest's `Shape`. In a display export, a column whose path ends in a group's own name, on the entity or on a
  reference (`ImportPaths.NamesGroup`), is `ServerOwned` under the path the file gives it, so the import is refused at that column. The plan sent back
  as overrides changes nothing; an override that names a slot is the user's choice and maps. A hand-made file's `Name` is still slot 1. Tests: the
  plan for an Arabic and an English reader, and an import by `Code`, in Update and in Upsert, of an Arabic reader's display export: refused, no name changed.
- **S3-2.** As ruled: `ReportPlan.Localized` is also true when a list or a summary is ordered on the server by a text or a navigation with more
  than one admitted slot, a summary's default order included. A pivot never sets it that way. After a switch the host starts at the first page. The test
  that pinned the old rule states the new one, with the order of a tenant of one language beside it. **Not covered by the ruling:** a chart whose
  dimension is a `path` to a name is also ordered on the server, and the client does not sort it. It is as it was, a question for the coordinator.
- **S3-3.** `TmRoleTabs` refreshes the record, quietly, when the content slot changes and the members are more than one. It is there and not in the
  members list, which loads with its tab: a switch made on the Permissions tab would leave the list in the old order. In edit mode the refresh reads the
  extras alone.
- **S3-4.** While a run is in flight, `#again` keeps the paging that run asked for. That holds for a refresh as well as for a switch.
- **S3-5.** `CompiledQuery.ContainsLocalized`, new, says whether any bound clause reads a localized field, and the page's flag is that. An access filter
  cannot set it, since it may not read one. Tests: a named filter, a default order and a service's search, each of which sets it, and none that does.
- **S3-6.** `LocalizedNameTests`: grants over `Name` beside one over `Name1`, through query, get by id, export, report, delete and delete by query, in both
  languages; a delete by query on `Name` in each language, checking which rows went and that a wrong count deletes none; a shared report whose reader
  also holds a grant over `Title`. `ExcelBackgroundTests`: an export started in English and one started in Arabic, over the same row, the name in the language of the
  request. `LanguageTests` of the agent tools: a member who prefers Arabic, with a grant over `Name` and one over `Name1`.
  **Proved by switching the protection off, locally.** With the `LanguageNeutral` wrapper alone removed, no caller saw another row and neither
  `LocalizedNameTests` nor `ExcelBackgroundTests` failed, so the finding is wrong that a test guards the wrapper: `PermissionClassifier` validates each stored grant as language neutral first and drops it, so the wrapper is the second lock, for criteria written in
  C# (`AccessContractTests` pins it). With both removed, five tests fail: the three of `LocalizedNameTests` over a stored grant, the
  background export and the agent tools'. S3-1's two import tests fail with its rule removed.
- **`formatVersion`.** Searched the code, the READMEs and the examples: none of mine shows 1 for a report. What is left is the versions of other documents,
  and tests that expect 1 to be refused.

## Stage 6: implementer notes

Commits: `edb69097b` (review 1 of stages 3 to 5), `5e5fd3936`, `a59b744a1` (merge of PC-F326) and the one that holds these notes.

- **Sweep.** Run again after the merge: nothing unreviewed, nothing to change.
- **Browser flows**, on a SQL Server container, in English and in Arabic, over the production build of the app. Two things came out of them:
  - *The language switch over customers ordered by name.* The flow, written in this stage, expected the answer to be marked `localized`. The app orders by the
    active slot, `coalesce(Name2, Name1)`, so it is the request that changes. The product was right and the flow wrong; it now checks the order sent and the
    one read. No browser flow makes the server mark a search page `localized`: `ReaderLanguageTests` covers that answer over HTTP and the host's own
    specs cover the read that follows.
  - *The centers tree* timed out in 4 of 8 runs, always on the first wait of a cold load. The watch shows the route's chunks still unanswered behind the
    service worker's install, and one failure's page shows the tree moments later. The flow waited 5 s with nothing else; it now uses `settleSearch`, as the other
    search flows do, and checks the same things. Not compared with the base code.
- **READMEs.** The client's says which pages a switch reads again, Abstractions' what a row page's flag means, and the two integration suites' what they now cover.

### Local checks

| Check | Result |
|---|---|
| Solution build, format proof (at `edb69097b`; no C# changed since) | 0 errors; 0 of 4,115 files |
| Core.Tests: Excel, Reports, Crud, Access, Sharing, Data | 3,242, 0 failed, 1 skipped |
| Queryex.Tests, Abstractions.Tests | 1,794 and 1,086, 0 failed |
| Core.IntegrationTests: Crud, Excel, Reports, Sharing (container) | 471, 39 skipped; the two nightly report budgets missed them beside other work (2,223 ms of 2,000; 602 MB of 512) and pass alone |
| Mcp.IntegrationTests; AspNetCore: reader language and reports (container) | 36, 2 skipped; 8; 0 failed |
| Client: touched specs after the merge | 180 passed |
| Client build, sizes (again after the merge); API, lint (before it) | pass |
| Acme production build, after the merge | initialJs 243.72 (warns at 244), searchRoute 121.76 of 122, detailsRoute 93.97 of 94.5 |
| Browser, run 1: search page, details save and reload, report journeys, import confirmation, search transfer, centers, language switch | 61 passed, 1 skipped, 4 failed: the two flows above, in each language |
| Browser, run 2: centers and the language switch, three times each | language switch 36 of 36; centers 16 of 18, before its wait was changed |
| Browser, run 3, after the merge: centers, type to search, tenant languages, dashboard journeys, entity access and picker, home transfer, report keyboard, cold deep link, role editor and roles, path picker, chart and pivot | 88 passed |
| Not run here: the accessibility flows and the rest of the browser suite | left to CI |

## Stages 3 to 5, check of the fixes

Reviewed from git at `99fdd1f42`; nothing was built or run by the reviewer. **0 blocking, 1 major, 2 minor.** The other fixes held, S3-6's answer included.

- **S4-1 (major): the rule of S3-1 is lost when a display export's header or sheet name is changed.** The rule needed a manifest column, found by the sheet's
  name and the exact header. A header retyped as `Name`, a renamed sheet, or an expression column headed `Name` went through the header index to slot 1.
- **S4-2 (minor): a role page restored from the tab's memory keeps the old language's member order** after a switch made on another page.
- **S4-3 (minor): `SPEC-AMENDMENTS.md` has no row** for S3-3 and for S3-5.

### Responses

- **S4-1.** Fixed. In a display export, a column that resolves with no language to a group's own name is server-owned, whether the manifest, the header or the
  plan sent back gave the path. An override that names a slot still maps, and a hand-made file's `Name` is still slot 1. One theory of three cases in
  `ImportMappingTests`: the header retyped, the sheet renamed to the entity's Arabic name for it, and the expression. Each failed before the fix, with `Name1`, mapped, `en`.
- **S4-2.** Fixed. `TmRoleTabs` keeps the slot each `members` extra was read in, by the extra itself, which the tab's memory hands back. A page that comes back
  with members of another slot reads them again, quietly. The spec leaves, returns, switches and returns; it failed before the fix. It costs the admin entry 0.05 KB.
- **S4-3.** The coordinator writes the rows.

## Integration of stages 2 to 6

platform-core was still at 08a0158be, merged in `a59b744a1`.

**A chart the server orders by a name is `localized`,** as ruled: whatever the server orders, or cuts by that order, by a text of several languages. The plan's flag
is now the one the ordering sets, with no condition on the kind of report. A pivot orders by its key columns alone, since its reader sorts the members, so it never sets it.
A chart ordered by its measure alone is not marked: its ties break by the numbered columns in a fixed order, the same for every reader.

- *The report page and the dashboard widget* read a chart again after a switch by the same code: the widget renders the same report host, and the tab's memory
  hands back the same result object, so the host still knows the language it was read in. The chart draws its points in the answer's order. Nothing else is relied on.
- *Tests.* The planner's theory has the chart cases, in two languages and in one. A test on a real database reads a chart cut to its first points in both
  languages: other points and the flag by the name, the same points and no flag by the measure. The host's spec reads a chart again on a page and in a widget.

### Local checks, on the integrated tree

| Check | Result |
|---|---|
| Solution build | 0 errors |
| Core.Tests: Excel and Reports | 1,339, 0 failed, 1 skipped |
| Core.IntegrationTests (container): Excel; Reports without the nightly budgets; `LocalizedNameTests` | 77, 123 and 12, 0 failed |
| Client specs: role page; report host, chart and dashboard page | 32 and 102 passed |
| ESLint on the touched files | pass |
| Client build, sizes, public API | pass; admin 32.10 of 32.5, reports 20.45 of 20.5 |
| Acme production build | 0 errors, 0 warnings; initialJs 243.71 (warns at 244), searchRoute 121.77 of 122, detailsRoute 93.97 of 94.5 |
| Format, on the changed C# files | 0 of 4,115 files |
| Sweep | 0 unreviewed, 0 to change |
| Not run here: the browser suite after these last changes | left to CI |

## CI on the integration, run 51090680974

Four causes, all this branch's.

- **The OpenAPI snapshot.** The text of `ReportResult.Localized` changed with the chart ruling and the Development document was not regenerated. Regenerated by
  `TELLMA_UPDATE_GOLDENS=1`; the diff is that one description.
- **`A_display_export_of_an_arabic_reader_imported_by_code…`** used the eighth widget, which `An_update_by_id_renames_a_code` renames, code and name, to `R-8`. In
  CI's log that test passes before this one fails. It has a row of its own now, the fifteenth. The branch's other new integration tests were read for the same fault and have none:
  `LocalizedNameTests` changes only rows above 100, which it adds and removes; the background export seeds its rows itself; the agent tools' test makes centers under a random code;
  `ReaderLanguageTests` writes nothing.
- **Focus after F2: the product was wrong.** A group's first cell registers as `Name1` and is marked `Name` on the page. `shown()`, which came with a merge of
  platform-core, looked it up by the key, found nothing and said the field was hidden, so Edit passed it by and focused the next field, `Name2`. The same on every
  details page that starts with a name. `TmField` now finds a cell's element in one place, by its mark, for `shown()` and for `focus()`. The kit's spec asserts that every cell on
  screen says it is shown; it failed before the fix.
- **A double-click on "Name" in the studio: the test was wrong.** On a tenant with several languages a group is a branch over its slots (0029 §11.2), and a double-click on a branch
  opens it and emits nothing, while Enter on it activates (0029 §11.3), as for a date field over its parts. The reader's name is still added in one step, by Enter
  through "Add to" (0034 §12.5) or by a drag. The flow adds it with Enter and checks that it is one column headed "Name". The path picker's spec now
  covers Enter and the double-click on a group of several languages. The studio's notes said that a double-click adds any field; they now say which.

**The class the sweep does not see: a name of a field or path as text.** Searched in the browser tests, and in the templates and code of the client, the packs and Acme:
`data-tm-field`, `data-key`, `data-field`, `path=`, `key=`, registered field paths, focus targets, the paths of a 422, and every quoted `Name`, `Title` and `Description`, with or without a number.

- *Client.* `tm-field.ts` had the only two lookups by `data-tm-field`; the one above was wrong. The rest hold: `<tm-field path="Name">` names the group and draws a cell per slot; columns, orders and
  tiles name the group; the dashboard's and the studio's fields register and focus by slot (`Title1`, `title1`); a 422's path names a slot, which is the key a field registers; a child
  grid finds a group's column by any of its slots.
- *Browser tests.* `[data-tm-field="Name"]` is the first slot's cell, by its mark, in every flow; `data-key="Name"` is the group's column or node; the bodies sent name slots.
  The studio's double-click was the only one that relied on a group having nothing under it. The other flows that drag or focus a studio field use `Center` and `Description`, neither of them multilingual.

**A test fault found on the way.** `setLanguage` loads the language's strings before it switches, and the branch's specs of a switch waited five turns for it. Under load the role page's
spec failed, and the ones that say "reads nothing again" could pass before the switch. `tmSwitchLanguage`, in the specs' shared helpers, waits for the switch itself, and the
role page's, the report host's and the search page's specs use it.

### Local checks

| Check | Result |
|---|---|
| Solution build; format on the changed C# files | 0 errors; 0 of 4,115 files |
| Acme.Web.Tests, in full | 81 passed |
| Core.IntegrationTests, all Excel classes (container) | 77 passed |
| Client specs: details, admin, reports, report studio, search | 1,527 of 1,528; the studio's first test, which waits 4 s for the studio's code, missed it beside the browser run, and passes alone (55 of 55) |
| Path picker's specs | pass, with the kit's and the details host's, 100 |
| Client build, sizes, public API, ESLint | pass; details 30.24 of 30.5, admin 32.10 of 32.5, report studio 12.46 of 12.5 |
| Acme production build | 0 errors, 0 warnings; initialJs 243.71, searchRoute 121.77 of 122, detailsRoute 93.97 of 94.5 |
| Browser, English and Arabic, on a container: the 34 spec files that open a path picker or a details form | 232 passed, 5 skipped, 1 failed: the studio's preview flow, whose first wait of 5 s for a cold studio ran out beside the client specs. It now opens the studio by `openStudio`, as the other studio flows do |
| Browser, repeated: the studio's preview flow | 4 of 4 |
| Browser, repeated: details keyboard, one at a time | 12 of 12; repeats side by side save the same customer and meet a 409 |
| Sweep | 0 unreviewed, 0 to change |
