# PC-ML01, review of the stage 3 to 5 fixes and stage 6

Reviewed from git only, at `99fdd1f42`: `dd6a4d22b`, `e213898d2`, `edb69097b`, `a59b744a1`, `5e5fd3936`, `99fdd1f42`.
Nothing was built or run. Every failure below is traced by reading, not reproduced. The uncommitted chart work was not read.

**Verdict: land after fixes. 0 blocking, 1 major, 2 minor.** S4-1 is the only one that should hold the landing; it is a small change in one method.

No path was found by which a criterion, stored or coded, follows the reader's language and so decides access.

## Findings

### S4-1 (major, narrow): the S3-1 rule is lost when a display export's header or sheet name is changed

`src/core/Tellma.Core/Excel/ImportMapper.cs:409-414, 463-466, 496-499` (`MapSheet`, `MapColumn`).

`readersText` needs a manifest column, which is found by the sheet's name and the exact, case-sensitive header. When either differs, `manifestColumn`
is null and the header goes to the header index. There the group's bare label and its technical name both give the group's path with no language
(`HeaderCandidates.cs`, `Builder.Group` and the `Technical(group.Name, ...)` before it). `ImportPaths.Resolve` turns that into slot 1, status `Mapped`.

**Failure.** Tenant `en, ar`. An Arabic reader exports the grid, retypes the header `الاسم` as `Name` (or renames the sheet to another name the import
knows, such as `Customers`), and imports by `Code` in Update mode. Every `Name1` is replaced by the Arabic text, with no error or warning. This is the
S3-1 failure again. A caller of the API that binds the renamed sheet with `sheetMappings` gets the same.

A column with no path in the manifest does it too: a display column that is an expression has a blank manifest path, so one headed `Name` falls through to the index and maps to slot 1.

It is rated major because the wrong value is quiet. It needs a user to edit the header or the sheet name, so it is much rarer than S3-1 was.

**Fix.** Decide by what the column resolved to, not by where the path came from. When the manifest's `Shape` is `Display` and there is no override that names a slot, a
column resolved with no language to a path that `NamesGroup` accepts is server-owned, whether the manifest or the header index gave the path. Add two cases to
`ImportMappingTests`: the header retyped, and the sheet renamed to the entity's name in the other language.

### S4-2 (minor): a role page restored from the tab's memory keeps the old language's member order

`client/projects/core/tellma-core/admin/src/roles/tm-role-details.ts:155-177` (`TmRoleTabs`), with
`client/projects/core/tellma-core/details/src/tm-details-controller.ts` (`#snapshot`, `#params`) and `details/src/tm-details-restore.ts:72`.

The effect sees only a switch made while the page is open: `readIn` starts undefined and takes the current slot. A remembered record that is not stale is shown with no read. The page
state marks entries stale on a permissions change and forgets them when the *tenant's* languages change, but does nothing on the reader's switch.

**Failure.** Open a role, go to another page, switch language, go back. The members show in the old language's order under the new names. In a role over the
cap, they are the old language's first rows. A refresh corrects it.

**Fix.** Keep the slot the extras were read in with the snapshot, and treat a snapshot of another slot as stale. Or have the effect start from that slot. Add a spec that leaves, switches and returns.

### S4-3 (minor): `SPEC-AMENDMENTS.md` has no row for two of the fixes

`plans/platform-core/SPEC-AMENDMENTS.md`, "From PC-ML01 (stages 2 and 3)". There are rows for S3-2 and for coded reports, but none for:

- S3-3: the role page reads its members again after a language switch (0018 §4.3, 0032 §5.4);
- S3-5: a page's `localized` also counts the default order, the named filters and a service's search, through the new public `CompiledQuery.ContainsLocalized` (0010 §F.24,
  0014 §5.2). The commit message of `edb69097b` names this as a deviation, but the amendments list does not.

**Fix.** Add the two rows, or the coordinator will not carry them into the specs.

## The six fixes

| Finding | State | What was checked |
|---|---|---|
| S3-1 | Fixed for an untouched file; see S4-1 | Editable exports and templates have another `Shape`, and a hand-made file has no manifest, so both still map `Name` to slot 1. A reference's code column is untouched. The two mapping tests would fail without the rule. |
| S3-2 | Fixed as ruled | Set for a list or a summary only, the default summary order included; a pivot is left out. The restart is at the first page. |
| S3-3 | Fixed while the page is open; see S4-2 | One quiet read, and in edit mode the extras alone. |
| S3-4 | Fixed | A run in flight keeps the page it asked for. A switch starts at the first row. A failed run does not loop. |
| S3-5 | Fixed | The flag covers every clause. The slot is in the compiled query's key and in the report plan's key. An access filter cannot set the flag. No page was found marked that should not be. |
| S3-6 | Fixed | Get, export, report, delete, delete by query, share, background export and agent tools are covered. By reading, they fail if both locks go. |

## Access (item 2)

The implementer's claim holds, and there are two independent locks.

- Every reader of stored grants goes through `PermissionClassifier`, which validates with `LanguageNeutral`. A grant that reads `Name` is recorded as drift and grants nothing. Saving
  such a grant is refused by `PermissionFilterRules`.
- Every filtered decision, from roles, coded criteria, owners or shares, is built by `AccessComposition.Admitting`, which wraps it in `FilterTree.LanguageNeutral`. A coded criterion that
  reads `Name` fails the compile, so it admits nobody. `AudienceResolver` wraps its leaves in the same way.
- `FilterBinder` keeps the neutral state through `Via`, `Exists`, `Not`, the junctions and the folded path. The cache keys tell a neutral filter from a plain one.
- No code was found that takes the wrapper off. The Acme related documents extra embeds the decision's own filter, wrapper included.

## Assertions (item 3)

All assertion lines the branch changes were read (about 150 files, by a script that keeps lines with an expectation). None was found that is wrong against the specs. The kinds that looked doubtful and are right:

- `path: "Name"` in report documents stays the group; `expr: "Name"` is the reader's text; ordering and drill filters name the slots.
- Validation errors name the slot (`Name1`), while the `property` argument is the group (`Name`), per ruling R1-C1.
- An `en, ar` file read into an `ar, en` tenant swaps `Name1` and `Name2` by language.
- Some access tests still hold `Name = 'x'` or `Name != 'hidden'` in a grant. They compare the text of the filter and never compile it, so they prove what they did before.

## Data and wire (item 4)

No reader of the old shape was found that fails quietly.

- Report documents are version 2, and version 1 is refused. Dashboard parameters and report widget settings refuse an unknown member.
- An old tab's save that sends `name` gets a 400 (`localized-member`), not an empty name.
- The client store's `tenants`, `me`, `entity:`, `inbox` and `assignments` documents are at format 2, as are the server's tags and cached sets. The other documents hold no renamed member.
- A draft kept in session storage from before is reconciled by the contract's fingerprint, and the notice counts what was dropped.
- `LocalizedText` is stored as a list of texts, not by member name. Old editable workbooks carry a language per column, so they resolve to the right slot.
- One change of meaning is by design: a bookmarked or pinned address, or a remembered filter, that holds `Name = '...'` now compares the reader's text, not slot 1.

## The merges

`e213898d2` and `a59b744a1` resolve their conflicts correctly. The code from the platform side has no old slot name left; the two request bodies in the MCP `EndpointTests` were changed to `name1`.

## Browser flows (item 5)

None is weaker in a way that hides a product fault.

- `centers.spec.ts` now waits for the read's answer and for the region to stop being busy (`settleSearch`), not 5 s for the grid. The same assertions follow. It no longer notices a slow
  cold load, which was not what it tested. It also ignores the status `settleSearch` returns; asserting 200 would make a refused read clearer.
- `entity-language-switch.spec.ts` checks the order the client sends, the first row, and that exactly one read was made. That is stricter than before.

## What reading could not settle

- Whether the tests and the browser flows pass.
- Whether each S3-6 test fails when only one of the two locks is removed.
- S4-1 and S4-2 as seen by a user; both are traced through the code only.
