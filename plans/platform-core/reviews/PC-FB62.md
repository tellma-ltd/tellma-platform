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

**What the tab now does** (rewritten after Review 1; the first version marked the tab's own tags and passed their late reports
over, which could leave the tab on an older bag):

- **A hub event replaces the pending one of the same tag.** The server publishes a write's event right after its commit, so
  the run is needless once the *last* reported value is held. This ends the sync for two writes whose results land in order.
  Settings events are the exception: each waits a random jitter of its own, so all their values must be held.
- **A write that ends after a later-started one asks for one sync.** The older result may be the last one adopted, and nothing
  in the results says which the server committed last.
- **A sync goes only after the results already adopted are stored.** An adoption shows at once but stores under the tenant's
  lock. With a sync already holding that lock, the store came after it and laid the older bag over the sync's answer.

Another tab's write between the two still syncs. When the results come first and the first write's event only after both, the
tab syncs once: nothing tells it that the event is not a newer write's.

**Bytes.** The first build of the fix put Acme's first frame at 56.56 KB, over its 56.5. The bytes came back from older code of
the refresher and of `TmPreferences` (the wait is one race, `adopt` builds one object, the overlay is read once). Their
behaviour is the same, and their older tests pass unchanged.

**Tests.** `tm-cache-refresher.spec.ts`, "two overlapping own writes", and "frees the lock at once…" for the wait.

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

**For issue 114.** "Found and fixed: a press on the session button's initials was lost when the photo replaced them before the
release. That is not what failed here: this run's snapshot shows the menu open, just after the 5-second wait ended, so the
press was kept and the menu came late. Why it was late is still unexplained: the overlays' chunk may have been slow, or the
page may have stood still. The next failure's error will say which element took the press, whether the chunk was in, and when
the panel joined the page, or that the page did not answer."

## Deviations and open choices

1. **Two overlapping own writes (PC-F382).** Spec 0025 does not say what they do. Sentences for §5.3, after "Out of order": "Of
   several hub events of one tag, settings aside, a pending sync tests only the last one's value. A write of the tab that ends
   after one that started later asks for one sync. A sync is sent only once the results the tab has adopted are stored."
   **One gap is left.** If two own writes commit in the opposite order to their start, *and* their events are published in the
   opposite order to their commits, *and* their results land in the order they started, the tab keeps the older bag until the
   next header. Tried on both versions with the events before the results: the code before this batch did sync, but ended on
   the older bag too, since the queued store undid the sync. No tag or result carries the commit order, so closing the gap
   means a sync for every overlap, which is the defect of issue 113, or an order sent by the server.
2. **A failed overlays' chunk (PC-F383).** A press that waits for a chunk whose load then fails is still dropped, and the
   next press tries again. This is the older behaviour, which its own test pins.
3. **The bell and the tray (PC-F383).** Fixed in this batch after Review 1 (R1-7).

## Sizes

In KB gzip, on local builds. No limit was raised.

| Chunk | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 57.82 | 57.84 | 58 |
| `@tellma/core/shell` | 19.81 | 19.82 | 20.5 |
| `@tellma/core/attention` | 6.10 | 6.11 | 6.5 |
| `@tellma/core/details` | 30.49 | 30.49 | 30.5 |
| `@tellma/core/search` | 32.03 | 32.03 | 32.5 |
| Acme `corePrimaryFirstFrame` | 56.4 (as given) | 56.44 | 56.5 |
| Acme `initialJs` | 243.9 (as given) | 243.85 | warns at 244 |
| Acme `searchRoute` | 121.8 (as given) | 121.76 | 122 |

## Checks

Every run used the machine's two-worker limits. The .NET rows are from the first round; no .NET code changed after Review 1. The
client rows are from the final code.

| Check | Result |
|---|---|
| Solution build | succeeded; `dotnet format` on the changed files is clean |
| `Tellma.Core.Abstractions.Tests`, in full | 1,094 passed |
| `Tellma.Core.Tests`, in full (8,013) | 3 failed: 2 were this batch's own new tests with mistakes in them (a wrong conflict cap, an unscripted statement), since corrected; 1 was a timing test, `BoundedPartStreamTests`, under full load. The three classes then passed alone (299). The full run was not repeated |
| `Tellma.Core.IntegrationTests`, SQL Server container | the `Migrator` and `Data` classes (194) and `DeleteActionPipelineTests` (17) passed |
| Acme `TenantMigrationTests` | 3 passed |
| Client build, `size:check`, `api:check`, `typecheck`, `typecheck:emitted`, `lint` | passed |
| `lint:test` | 624 passed |
| `core` unit tests, in full | 5,442 passed |
| Acme client: Release build with budgets, unit tests, lint | passed (42 tests) |
| Showcase `menu.spec.ts`, WebKit and Chromium | passed (first round) |
| Acme browser specs that open the session menu or touch preferences, and both multi-tab specs, `en` and `ar`, SQL Server container | 269 passed, 1 failed: `entity-access.spec.ts`, see below |

**The failure is not this batch's.** "settles the centers tree promptly…" opens the centers as a tree, then chooses the list. It
holds its preference writes, but now and then one reaches the server. The list is then stored for that user, and every later
run on the same server fails. Repeated on the final code and on a build with the refresher and the preferences service from
before this batch, it did the same on both: two passes, then every run failed. Probably the write goes as the page is hidden,
which the test's quiet departure does not stop (it stops only `pagehide`). It was not fixed here, and it can fail in CI, where
both languages share a server.

**Not run:** the other integration classes, the other Acme browser specs, the nightly and performance tiers, Firefox, and the
smoke suite.

## What to examine hardest

- `TmCacheRefresher`'s rewritten wait: a tab that leaves the tenant during it must still cancel, and no timer or listener may
  outlive it.
- `TmCacheRefresher`: the three rules under PC-F382, and the gap named in Deviation 1.
- `button::before` now lies above a button's contents. Nothing inside an app bar button takes a pointer of its own today; a
  tooltip or a link put there later would not receive one.
- The three regenerated migrations against their snapshots.

## Review 1

### Findings

Read, not run: no build or test was run, and every scenario below comes from reading the code. The branch's own CI run was
skipped (51464296537), so nothing here has passed a gate yet. Counts: 0 blocking, 1 major, 6 minor.

#### Major

**R1-1. When two own writes' results land in the other order, the tab now keeps the older bag, where the old code repaired it.**
`client/projects/core/tellma-core/src/state/sync/tm-cache-refresher.ts:311-314, 466-474, 680`; pinned by
`tm-cache-refresher.spec.ts`, "sync once, at the next header, when the results land in the other order".
The notes call this order "unchanged". It is not. The held tag is P2 and the server's is P3, and the reports of P3 are dropped:
- *Events before the results.* The old run tested "P3 is held" after both results, failed, and synced within 2 s. Now P3's
  adoption drops that call, P2's adoption drops the other, and the run ends with the tab on P2. This is one of the four tests
  that "failed on the old code, with the extra sync": that sync was the repair.
- *P3's event after both results.* The old code saw P3 differ from P2 and synced. Now the mark passes the event over.
- *Another tab's older result.* Tab A adopts its own P3, then tab B's late P2 reaches A through the store. If A leads, the
  mark passes over P3's event there too.

*Scenario:* `TmPreferences` sends a curated and a write-behind save side by side (`tm-preferences.ts:523-527`), and each
result carries the whole bag. P3's bag holds both keys and P2's lacks the second. P3 lands first and ends the second key's
overlay; P2 then stores the bag without it. The user's choice visibly reverts, in every tab since the store broadcasts it, and
stays so until some later response carries a header. An idle page sends none.
Spec 0025 §5.3 makes any reported tag that differs from the held one *wanted*. "The next header repairs it" says what repairs
at the latest; it does not ask for the event to be ignored. The sentence proposed under Deviation 1 would make this the rule.
*Fix:* pass over a report only when the held document is known to be the newer one. Two ways:
- Let the hub's order decide. Events come in commit order, so a pending run keeps the last reported value of each tag and is
  needless only when that one is held. P2 then P3 with P3 held ends; P2 then P3 with P2 held syncs.
- Or note each write's start in `ɵwriting`. When a write that started earlier is adopted after a later one, drop no call, set
  no mark, and ask for one sync. At worst this costs one sync that was not needed.

Either way, set a mark only when the held tag equals the adopted one after `ɵshow`: with no `me` document held, `adopt` shows
nothing, yet still marks the tag, so the header that would have fetched the document is passed over.
Change the two reversed tests to expect the repair with the events first, and add one with P3's event after both results.

#### Minor

**R1-2. The core README still says that a long-keyed stack compares no stamps.** `src/core/Tellma.Core/README.md:1985-1986`.
"A stack whose keys are `long` compares no stamps: a delete of it given stamps is `BadRequestException` before any round trip"
is the refusal PC-F380 removed. Issue 124 asks for the READMEs. *Fix:* delete the sentence.

**R1-3. The press layer now lies over the focused skip link.**
`client/projects/core/tellma-core/shell/src/app-bar/tm-app-bar.ts:339-344`; `shell/src/frame/tm-shell-frame.ts:187-189`.
The app bar's buttons are positioned but make no stacking context, so `z-index: 1` on their `::before` joins the frame's
context, where the skip link also has `z-index: 1`. The header comes later in the page, so the transparent layer wins.
*Scenario:* below 576 px the skip link spans about 8 to 127 px and Menu's layer 42 to 72 px, the full height of the bar. A tap
on the middle of the visible skip link, which a screen reader or voice control may send, opens the launcher. Above 576 px,
Menu covers the link's end half. Before the change the link was on top. The Enter key is unaffected, and it is all the browser
test presses. The positions are computed from the styles, not measured.
*Fix:* `isolation: isolate` on `button`, as the bell's button has (`attention/src/tm-attention-buttons.ts:116`). Add a check
with `elementFromPoint` at the focused link's middle.

**R1-4. The rewritten wait's way out has no test.** `tm-cache-refresher.ts:707-727`.
The specs leave the tenant or hide the page while the run waits for the lock, re-reads, or syncs, never during this wait. If
`left` were taken out of the race, no spec would fail: the run would hold the tenant's lock for up to 2 s more, for every tab.
By reading, the rewrite is right: `ended()` checks the signal on both sides of the wait, the timers and the listener are
cleared on every way out, a failed write settles through its `finally`, and writes that start during the wait do not extend
it. *Fix:* two tests, one in the throttle and one with a write in flight: leave the tenant, expect the lock free at once, no
sync, and `vi.getTimerCount()` back to what it was.

**R1-5. A mark names no tag, on a premise that does not hold.** `tm-cache-refresher.ts:201-205, 314, 470-473`.
The comment says a tag is a GUID, so its kind need not be named. The server gives one GUID to every tag a batch moves
(`DataBatch.Tag`; `DataExecutor.cs:300-325`). Only the format versions keep the wire values apart (1, 3 and 2 today), and each
moves on its own. *Scenario:* two of them become equal, a save moves `settings` or `preferences` together with a list, and the
own save's mark swallows the `entities` report, so a stale list stays. *Fix:* put the tag's name in the mark
(`trigger + name + value`) and correct the comment. Also cover the marks of `settings` and `me`, which no test reaches: the
overlap tests adopt only `locale` and `preferences`.

**R1-6. The failure's report can hang on the very page it is meant to describe.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/support/shell.ts`, `openSessionMenu` and `sessionPressReport`.
`page.evaluate` has no timeout of its own. If the page stands still, which the notes name as one of the two open explanations
of issue 114, the report never returns, the caught error is never thrown again, and the run shows a bare test timeout in place
of the assertion. It cannot turn a failure into a pass. *Fix:* race the report with a few seconds, and fall back to "The page
did not answer." The recording also stays on after the menu shows; stop it there.

**R1-7. The bell's and the tray's buttons keep the fault, with no record outside this file.**
`client/projects/core/tellma-core/attention/src/tm-attention-buttons.ts:128-136`.
Their layer has `z-index: -1`, under the contents, so a press on a counter or a ring that goes before the release is lost, as
the avatar's was. Leaving them out of this item is fair. *Fix:* file it, or give them a second layer over the contents.

#### The implementer's deviations

1. **An own write's late report:** justified when the results land in the order of the commits; not as worded, because of R1-1.
2. **A failed overlays' chunk:** justified. It is older behaviour with its own test.
3. **The bell and the tray:** justified as scope, once filed (R1-7).

#### The issues

- **124:** can be closed once R1-2 is fixed. The type, its registration, both removed refusals, the three migrations with their
  snapshots, and the tests match the issue's list. The web surface sends no stamps on a delete, so no client bound changes.
- **53:** can be closed. The fault was the story's, the implementer ran the axe tests in WebKit, and the nightly tier keeps them.
  Firefox was not run; the issue says it passed before.
- **113:** can be closed once R1-1 is fixed. Say in the closing note that the fix covers the tab that wrote. A leader in another
  tab holds no marks, so a late event of the first write can still cost it one sync.
- **114:** should stay open. The fault that was fixed is real but is not the one that failed: the run's snapshot shows the menu
  open, late. Nothing in this change makes it open sooner, so the test can fail the same way. Record the new diagnostic there and
  close it on the next failure's evidence, or after an agreed quiet period.

#### Not settled by reading

- Whether the regenerated migrations equal what dotnet-ef produces. Their three blocks, hashes, grants, keep lists and
  snapshots agree with each other.
- The axe result in Firefox, the skip link's exact overlap in a browser (R1-3), and how often two results swap (R1-1).

### Responses

**R1-1. Valid, fixed.** The marks are gone, and so is the dropping of answered calls. The hub's order decides, as preferred, but
it did not suffice alone. The server publishes an event after the commit, from each request, so the events' order is close to
the commits' but not guaranteed; and with no event at all nothing asked for the repair. So the write's start order is used too:
an older write that ends last asks for one sync. The tests also showed that the repair of the code before this batch
could undo itself: the older result's store write waited behind the sync and then replaced its answer. Run on that code, the
three reversed tests all end on the older bag or sync twice. A sync now goes after such writes.
The two reversed tests are turned round, and a third has no events. Added: P3's event after both results; the commits in the
other order; another tab's late result reaching a leader through the store; adoption with no `me` document held; two settings
events in either order. Ten of these tests fail on the reviewed code, and each of the start-order and store-first rules has
tests that fail without it. Deviation 1 and its sentences are rewritten. It also names the one gap that is left.

**R1-2. Valid, fixed.** The sentence is deleted.

**R1-3. Valid, fixed.** `isolation: isolate` on the app bar's `button`. `keyboard-shell.spec.ts` checks `elementFromPoint` at the
focused skip link's middle, at the default width and at 390 px, in English and Arabic. Without the rule the
English test fails. The Arabic one passes either way, since the shorter label's middle lies clear of the button.

**R1-4. Valid, tests added.** One in the throttle and one with a write in flight: the lock is free at once, no sync goes, and the
timer count is back to what it was. Both fail with `left` taken out of the race.

**R1-5. Valid, and settled by R1-1.** The marks are removed altogether, so there is no mark to name or test, and the wrong
comment went with them.

**R1-6. Valid, fixed.** The report races a 3-second limit and falls back to "The page did not answer." The recording stops once
the menu shows.

**R1-7. Valid for the job ring, not for the counter; fixed.** The counter takes no pointer (`pointer-events: none`), so it cannot
lose a press. The ring is removed when its job ends, and can. The bell and the tray now have a second layer, `button::after`,
over their contents. The test therefore takes away the ring, not the counter, during a press, and fails without the layer.
