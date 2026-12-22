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
  - The client side was only dry-run.
- **`sweep.mjs`** lists the bare names no compiler checks, against `ledger.json`. The production
  sources are reviewed: 154 lines, 33 of them to change. About 2,650 lines in the tests and
  `client/` are left for stage 2.
- **`regenerate.mjs`** was only dry-run: there is nothing to regenerate yet.

### Stage 1: what changed

Today the group's name equals its first slot's property name, so no output can change. The proof is
that no golden or fixture changed.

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

**Tests.** Each side has a model whose first slot is numbered too, so no property has the group's
name: `Excel/NumberedSlotsTests.cs`, and `tmNumberedSlots()` in `tm-entity.testing.util.ts`. Run
against the old sources, 13 of the 16 server cases and all 4 client tests fail. The 3 server cases
that pass there are ones the old code already got right. The existing suites cannot fail, because the
two names are equal there.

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
7. **Stage 2 sites missing from the hand list**:
   - `nameof(X.Title) + slot` concatenations in `DashboardReadThrough.cs` and
     `ReportLayout.Pivot.cs`, which would yield `Title12`.
   - `SaveRun.Checks`, `ResultSetCursor` and Acme's `invoice-search.ts`.
   - `HeaderCandidates`, which needs the group's bare name as a technical header of its own once no
     property adds it.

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

### New estimate for stages 2 to 6

Agent hours, as the design counts them: touched-area builds and tests included, reviews and CI not.
Only the server rename is measured (about 25 minutes); the rest is judgement.

| Stage | Design | Now | Why |
|---|---|---|---|
| 2 | 6 | 6.5 | The server rename is mechanical, but about 40 `nameof` sites and 2,650 swept lines are reviewed by hand, and the client side has not run |
| 3 | 3.5 | 3.5 | Nothing learnt |
| 4 | 2.5 | 2 | The select plan's key is done |
| 5 | 1.5 | 1 | `ImportPaths`, `ExportPlanner` and the headers already tell the group from the slot |
| 6 | 1.5 | 2 | Four vector files are maintained by hand |
| Labels (`label1` to `label3`) | 1.5, not in the total | 1.5 | Approved since |
| Total | 15, or 16.5 with labels | 16.5 | |
