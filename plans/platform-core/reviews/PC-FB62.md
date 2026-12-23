# PC-FB62: Stamped deletes on 64-bit keys, and three small investigations

## Implementer notes

PC-FB62 is a fix batch of four items: **PC-F380** (#124), **PC-F381** (#53), **PC-F382** (#113) and **PC-F383** (#114).
Base 3558c68f6. No item was dropped. No `docs/` file changed. ARCHITECTURE.md already lists `BigIdStampList`, so it needed
no edit.

### PC-F380: stamped deletes on 64-bit keys

**What was wrong.** A delete by ids with expected stamps was refused for an entity with a `long` key, first by the service
as a bad request and then by the data layer. Spec 0012 §9.2 gives these deletes a list of their own.

**The fix.** `BigIdStampList` (`Id bigint`, `ModifiedAt datetimeoffset(7)`) stands beside `IdStampList`, and `CoreFeature`
contributes it. `DataBatch.Delete` binds the list of the key's type. Both refusals are gone. The checks of a missing stamp,
of a count other than the ids' and of an entity with no stamp are as they were.

**Migrations.** The tenant migrations and snapshots of Acme, the migrator's test distribution and the shared entity fixture
were regenerated with dotnet-ef 10.0.16. Against the old ones, only the new type's block, its entry in the keep list, its
model and the migrations' ids and times differ.

**Tests.** `DeleteStatementTests` (the statement's golden text, with an id above the `int` range), `WriteOperationTests`
(the stamps ride beside their ids, and a missing one is refused at its id), `DeleteActionPipelineTests` on SQL Server (a
changed row refuses the whole delete, naming the row; the right stamps delete), `StandaloneShapesTests` and
`ModelCompositionTests` for the type's shape. The first three were run on the old `DeleteRun` and `DataBatch.Deletes`, and
failed there with the two refusals.

### PC-F381: the menu story's trigger in WebKit's dark theme

**What was wrong.** The story, by leaning on the browser's defaults. Its trigger was a plain `<button>` with no colours.
WebKit paints that button dark, yet reports a light computed background, and axe reads the computed one: white text on
`rgb(192, 192, 192)`. Neither the menu nor its panel was at fault.

**The fix.** The story's trigger takes its background, text and border from the theme's tokens.

**Tests.** `menu.spec.ts`'s axe tests now run on every engine (`@cross-engine`), in both themes. The dark one failed on
WebKit before the fix. No axe rule is switched off.

### PC-F382: two overlapping preference writes from one tab

**The code path.** `TmCacheRefresher.observe` → `#join` → `#run` → `#sync`. A write's header and its hub event start a run
that ends without a sync once the held tag equals the reported one. With two writes in flight, the second result moves the
held tag on before the check, so the first write's tag is never the held one again, and the run syncs.

**The verdict depends on the order in which the results come:**

- **In commit order: a defect, fixed.** Spec 0025 §4.4 says a tab that adopted its own write does nothing. An adopted result
  now drops the pending calls it answers. It also marks its tag as the tab's own, so that a header or an event that comes
  later is passed over, once for each. Tags are GUIDs, so a mark can never match another write.
- **In the other order: the allowed case, unchanged and pinned.** §5.3 says an out-of-order adoption may store an older bag,
  and the next header repairs it. The tab ends on the older bag, and the next header syncs once.

Another tab's write between the two still syncs.

**Bytes.** The first build of the fix put Acme's first frame at 56.56 KB, over its 56.5. The bytes came back from the
refresher's older code: the wait for the throttle and the writes in flight is one race in place of a hand-written state
machine, the two "nothing left to sync" checks are one function, and the tags are compared as pairs. Its behaviour is the
same, and its older tests pass unchanged.

**Tests.** `tm-cache-refresher.spec.ts`, "two overlapping own writes": the two answers held in each order, with the events
before the results, after them, and absent. Four failed on the old code, with the extra sync.

### PC-F383: the session menu not opening on its first press

**A real way to lose a press, found and fixed.** A browser sends no `click` when the element that took the press leaves the
page before the release. The session button spread `button::before` over its contents, so that the press would land on the
button itself. The avatar is positioned and comes later in the page, so it lay above that layer. A press on the initials
was lost when the photo replaced them before the release. The layer now has `z-index: 1`. It serves every button of the app
bar.

**It is not what failed in #114.** That CI run's page snapshot, taken just after the 5-second wait ended, shows the menu
open. The press was not lost there: the menu came late. The log does not say whether the press waited for the overlays'
chunk or the page itself stood still. The wait was not made longer, and the test still presses once.

**What the next failure tells.** `openSessionMenu` records its one press in the page. When the menu does not show, the error
also says which element took each half of the press and the click, whether the chunk was in, when the panel joined the page,
and what the button says of itself. Seen in a real failure: with the overlays' chunk held for 6 seconds, the error named the
three events on the button, "the chunk not in", and "the panel never joined the page".

**Ruled out.** By a test that holds the moment open: the chunk's avatar replacing the initials during the press (the layer
already covered them), and the tenant's name replacing its skeleton. By reading: a press before the chunk is kept and runs
when it lands; the menu closes only on a press outside, Escape, Tab or a detach, and its trigger does not count as outside;
`closeAll` runs only as the page is destroyed or the tenant changes; the menu has no items only without a tenant.

**Tests.** `tm-tenant-shell.spec.ts`, "a press during which its contents are replaced", with the browser's own mouse. The
photo's test failed without the `z-index`. The other two pass without it, and are kept as guards.

## Deviations and open choices

1. **An own write's late header or event (PC-F382).** Spec 0025 does not say what happens to a report of the tab's own write
   that comes after a later own write's result. It now says nothing new. Sentence for §5.3, after "Out of order": "A header
   or an event that reports a tag the tab adopted from its own write starts no sync, even after a later write's result has
   replaced that tag."
2. **A failed overlays' chunk (PC-F383).** A press that waits for a chunk whose load then fails is still dropped, and the
   next press tries again. This is the older behaviour, which its own test pins.
3. **The bell and the tray (PC-F383).** Their buttons live in another component, and their unread ring can appear or go
   during a press. They were outside this item, and were not changed.

## Sizes

In KB gzip, on local builds. No limit was raised.

| Chunk | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 57.82 | 57.82 | 58 |
| `@tellma/core/shell` | 19.81 | 19.81 | 20.5 |
| `@tellma/core/details` | 30.49 | 30.49 | 30.5 |
| `@tellma/core/search` | 32.03 | 32.03 | 32.5 |
| Acme `corePrimaryFirstFrame` | 56.4 (as given) | 56.48 | 56.5 |
| Acme `initialJs` | 243.9 (as given) | 243.87 | warns at 244 |
| Acme `searchRoute` | 121.8 (as given) | 121.75 | 122 |

## Checks

Every run used the machine's two-worker limits.

| Check | Result |
|---|---|
| Solution build | succeeded; `dotnet format` on the changed files is clean |
| `Tellma.Core.Abstractions.Tests`, in full | 1,094 passed |
| `Tellma.Core.Tests`, in full (8,013) | 3 failed: 2 were this batch's own new tests with mistakes in them (a wrong conflict cap, an unscripted statement), since corrected; 1 was a timing test, `BoundedPartStreamTests`, under full load. The three classes then passed alone (299). The full run was not repeated |
| `Tellma.Core.IntegrationTests`, SQL Server container | the `Migrator` and `Data` classes (194) and `DeleteActionPipelineTests` (17) passed |
| Acme `TenantMigrationTests` | 3 passed |
| Client build, `size:check`, `api:check`, `typecheck`, `typecheck:emitted`, `lint` | passed |
| `lint:test` | 624 passed |
| `core` unit tests, in full | 5,433 passed |
| Acme client: Release build with budgets, unit tests, lint | passed (42 tests) |
| Showcase `menu.spec.ts`, WebKit and Chromium | passed |
| Acme browser specs that open the session menu, `en` and `ar`, SQL Server container | 134 passed |

**Not run:** the other integration classes, the other Acme browser specs, the nightly and performance tiers, Firefox, and the
smoke suite.

## What to examine hardest

- `TmCacheRefresher`'s rewritten wait: a tab that leaves the tenant during it must still cancel, and no timer or listener may
  outlive it.
- `TmCacheRefresher`: the run whose calls were all answered (it ends with no sync), and a mark whose event never comes. It
  stays in memory until the page is left, at most two short strings for each write.
- `button::before` now lies above a button's contents. Nothing inside an app bar button takes a pointer of its own today; a
  tooltip or a link put there later would not receive one.
- The three regenerated migrations against their snapshots.

## Review 1

### Findings

### Responses
