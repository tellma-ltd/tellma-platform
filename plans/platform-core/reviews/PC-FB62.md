# PC-FB62: Stamped deletes on 64-bit keys, and three small investigations

## Implementer notes

PC-FB62 is a fix batch of five items: **PC-F380** (#124), **PC-F381** (#53), **PC-F382** (#113), **PC-F383** (#114) and
**PC-F386**, found while Review 1 was answered.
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

- **While the tab has a write in flight, a `preferences` event replaces the pending one.** The server publishes a write's event
  right after its commit, so the run is needless once the *last* reported value is held. This ends the sync for two writes
  whose results land in order. With no write in flight, and for every other tag, each reported value must be held.
- **A write that ends after a later-started one asks for one sync.** The older result may be the last one adopted, and nothing
  in the results says which the server committed last. No other tab's sync answers that call.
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

### PC-F386: a held preference write that reached the server

**What was wrong.** The tests' helper, not the app's routes. `leaveHeldWrites` quiets a page's `pagehide` before it leaves. Chromium
then fires `visibilitychange` on the same page, now hidden, and the app saves its queued preferences there with an ordinary
request. The page is already going, so Playwright never shows that request to the context's route. The browser cancels it, and the
server then either gives it up or commits it first. When it commits, the shared reader's list view is stored, and every later run on
that server fails.

**The evidence.** With `fetch` recorded in the page, the route recorded in the test and the host's log beside them:

| Departure | What the page sent | The route saw | The host logged |
|---|---|---|---|
| quieted, as the helper did | one plain `preferences/set`, after `pagehide`, while hidden | nothing | the request, answered 499 |
| not quieted | the same body twice: a keepalive send at `pagehide`, then the plain one while hidden | nothing | both |

So it was no second page, no dropped route and no keepalive send.

**The fix.** `quietDepartures` stops both events, in the window's capture phase, ahead of every listener of the app. Every flow that
holds writes goes through it, by `holdUserWrites` or `holdPreferenceWrites`.

**The guard.** The test deletes the reader's stored view before it opens the centers, so what an earlier flow left cannot fail it.
That would hide a leak from this test, so the leak has tests of its own.

**Tests.** `page-watch.spec.ts`, "has … leave a page that sends none of a choice just made", once for each of the two hooks.
Both fail with the old helper, in both languages. The centers test then ran ten times in each language on one server, with the
guard taken out: 20 passed, and the host logged no preference write at all.

**A second hole, in the hold itself.** The host's log of the flows that hold writes still showed stored writes. Matched against the
tests' times, four came from the import test of `search-axe.spec.ts`: it holds tenant 1, the helper's default, and works in
tenant 2. The app saved the page visited (`nav.recent`) there while the page was still open. Both holds now cover every tenant, and
`holdPreferenceWrites` takes no tenant. `page-watch.spec.ts` has "end the writes of a flow held in another tenant too" for each hook;
both fail with the old hold, in both languages. With the fix, 12 runs of the two files' import tests
passed, and the host logged no preference write. The keyboard import of `keyboard-only.spec.ts` had held nothing, so a slow run could
have stored its Update mode, on which the next run's arrow key would move past Update. It now holds its writes too.

**A finding in the app, not fixed.** The second row of the table is what a user's own page does: as it closes, `TmPreferences` sends
its queued write-behind keys twice, first from `#pagehide` and then from the hidden flush, which does not know they were just sent.
The values are the same, so nothing is lost or wrong. It costs the server a second write, often cancelled. The change belongs in
`tm-preferences.ts`, which is in the first frame.

## Deviations and open choices

1. **Two overlapping own writes (PC-F382).** Spec 0025 does not say what they do. Sentences for §5.3, after "Out of order":
   "While a tab has a write of its own in flight, its pending sync tests only the last `preferences` value the hub's events
   reported. A write of the tab that ends after one that started later asks for a sync, which no other sync answers. A tab sends a
   sync only once the results that tab has adopted are stored."
   **Three gaps are left.** In each the tab keeps the older bag until the next header, and the code before this batch did no
   better:
   - Two own writes commit in the opposite order to their start, their events are swapped against their commits, and their results
     land in the order they started.
   - An own write commits, then another device's. Their events are swapped and both arrive before the own write's result. One
     swap is enough here.
   - A tab's result waits for the lock while another tab syncs, a third writer commits before that sync is answered, and the
     result is stored over the newer answer. The window is the other tab's throttle, up to 2 s, and its request.
   The first two need a commit order from the server, or a sync for every overlap, which is the defect of issue 113. The third
   could be closed in `adopt`, but its bytes do not fit the first frame with room to spare.
2. **A failed overlays' chunk (PC-F383).** A press that waits for a chunk whose load then fails is still dropped, and the
   next press tries again. This is the older behaviour, which its own test pins.
3. **The bell and the tray (PC-F383).** Fixed in this batch after Review 1 (R1-7).

## Sizes

In KB gzip, on local builds. No limit was raised.

| Chunk | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 57.82 | 57.83 | 58 |
| `@tellma/core/shell` | 19.81 | 19.82 | 20.5 |
| `@tellma/core/attention` | 6.10 | 6.11 | 6.5 |
| `@tellma/core/admin` | not noted | 32.19 | 32.5 |
| `@tellma/core/details` | 30.49 | 30.49 | 30.5 |
| `@tellma/core/search` | 32.03 | 32.03 | 32.5 |
| Acme `corePrimaryFirstFrame` | 56.4 (as given) | 56.43 | 56.5 |
| Acme `initialJs` | 243.9 (as given) | 243.87 | warns at 244 |
| Acme `searchRoute` | 121.8 (as given) | 121.76 | 122 |

## Checks

Every run used the machine's two-worker limits. The .NET rows are from the first round; no .NET code changed after Review 1. The
client rows are from the final code, but for `lint:test` and the Acme client's unit tests and lint, which ran before Review 2.

| Check | Result |
|---|---|
| Solution build | succeeded; `dotnet format` on the changed files is clean |
| `Tellma.Core.Abstractions.Tests`, in full | 1,094 passed |
| `Tellma.Core.Tests`, in full (8,013) | 3 failed: 2 were this batch's own new tests with mistakes in them (a wrong conflict cap, an unscripted statement), since corrected; 1 was a timing test, `BoundedPartStreamTests`, under full load. The three classes then passed alone (299). The full run was not repeated |
| `Tellma.Core.IntegrationTests`, SQL Server container | the `Migrator` and `Data` classes (194) and `DeleteActionPipelineTests` (17) passed |
| Acme `TenantMigrationTests` | 3 passed |
| Client build, `size:check`, `api:check`, `typecheck`, `typecheck:emitted`, `lint` | passed |
| `lint:test` | 624 passed |
| `core` unit tests, in full | 5,447 passed, 2 failed beside the browser runs, both on timing (`provide-tellma.spec.ts`, `tm-zone-check.spec.ts`); the two files then passed alone (70) |
| Acme client: Release build with budgets, unit tests, lint | passed (42 tests) |
| Showcase `menu.spec.ts`, WebKit and Chromium | passed (first round) |
| Acme browser specs that open the session menu or touch preferences, and both multi-tab specs, `en` and `ar`, SQL Server container | 269 passed, 1 failed (PC-F386); before Review 2 and PC-F386 |
| Acme browser specs that hold writes, and both multi-tab specs, `en` and `ar`, on the final code | 289 passed, 7 skipped; the host logged one stored preference write, from the multi-tab settings flow, which holds nothing and has a tenant of its own |
| The centers test of `entity-access.spec.ts`, 10 times in each language on one server, without its guard | 20 passed (before the hold covered every tenant) |

**Not run:** the other integration classes, the other Acme browser specs, the nightly and performance tiers, Firefox, and the
smoke suite.

## What to examine hardest

- `TmCacheRefresher`'s rewritten wait: a tab that leaves the tenant during it must still cancel, and no timer or listener may
  outlive it.
- `TmCacheRefresher`: the three rules under PC-F382, and the gaps named in Deviation 1.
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
tests that fail without it. Deviation 1 and its sentences are rewritten (and again after Review 2).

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

## Review 2

Scope: `tm-cache-refresher.ts`, `tm-preferences.ts`, their callers and specs, 3558c68f6 against 89fc90745. Read, not run: every
trace below comes from the code. Counts: 0 blocking, 2 major, 2 minor.

In one tab the three rules hold, and no interleaving I found ends worse than at 3558c68f6. With a leader in another tab, rule 1
loses a repair the old code made (R2-1), and rule 2's sync can be cancelled by a sync whose answer is then overwritten (R2-2).

Notation: F is the tab that writes, L the leader in another tab (only L gets hub events). Tags: P0 held at the start; A and B are
the two later `preferences` tags, B the server's final one. `[x][y]` is the order on the tenant's sync lock.

### Findings

#### Major

**R2-1. Rule 1 drops a repair the old code made, in a tab that has no write of its own in flight.**
`client/projects/core/tellma-core/src/state/sync/tm-cache-refresher.ts:337-344` (`name` at 343), 654.
An event replaces the pending test of the same tag even when the replaced value is the newer one and nothing in this tab
explains the older one. The implementer's own response to R1-1 says the events' order is "not guaranteed" to be the commits'.

*Interleaving 1, no own write at all.* The held `permissions` tag is T0. An administrator's two edits move it to T1, then T2.
1. L has a sync X in flight (header, poll, reconnect). The server read T1 for it. X's run is closed, so nothing joins it.
2. The events arrive swapped. T2 is wanted, so run R starts and queues behind X. T1 is also wanted (the mirror still says T0),
   and replaces T2's test.
3. X stores the envelope at T1. R re-reads, finds T1 held, and ends without a sync.

Every tab keeps the grants of T1. The old run tested T1 *and* T2, failed, and synced within 2 s. `preferences` does the same when
another device or an administrator makes the two changes.

*Interleaving 2, Deviation 1's own case with the leader in another tab.* F starts W1, then W2. W2 commits first (A), then W1 (B).
1. A sync X is in flight or waits out the throttle in some tab, so it holds the lock.
2. F gets B, then A, in the order they started, so rule 2 asks for nothing. The lock's queue is `[X][store B][store A]`.
3. L gets the events B, then A. Its mirror still says P0, so both are wanted. R queues last, and A's test replaces B's.
4. X ends, B and A are stored, R finds A held and ends.

The bag of A lacks W1's key, so the user's curated choice reverts in F and in every tab until a later response carries a header; an
idle page sends none. The old R tested both, failed on B, synced with A held and stored B. F's stores were already done, so
nothing undid that sync. So Deviation 1's "ended on the older bag too" is true only when the writer is also the leader.

*Fix (small):* replace a test only where rule 1 is needed: for the tag own writes move, while this tab has one in flight.
```ts
trigger === 'event' && name === 'preferences' && this.#writes.get(tenantId)?.size ? name : undefined,
```
`permissions` is never moved by a write this tab counts, and `settings` stays excluded. Issue 113's case (both events while the
tab's own writes are in flight) still costs no sync. A leader in another tab again syncs once for F's pair, as it did before the
batch. What remains is L having a write of its own in flight at that moment. By reading, the existing tests still pass.
*Test:* `refresh(17, ['tenant'], 'leader')` with a gated answer at `A2`; observe `A3`, then `A2`, as events; open the gate; expect a
second sync and `A3` held. It fails on 89fc90745.

**R2-2. Rule 2's sync is skipped when another tab's sync goes out before the older result is stored, and the older bag stays.**
`tm-cache-refresher.ts:502-503`, with 409-410 and 606-609.
The write's end calls `refresh`, which any sync sent after the call makes needless. But the older result is stored later, when the
lock frees, so it can land on top of that sync's answer. The run then takes the overwritten answer as proof.

*Interleaving, F writes and L leads.* W1 (A) and W2 (B) commit in that order, and the results land swapped.
1. t=40 ms: L gets event A and syncs at once, since it knows nothing of F's writes. The answer (A) is stored.
2. t=65: L gets event B. Its run takes the lock and waits out the 2 s throttle inside it.
3. t=90: F gets B; its store queues behind L. t=300: F gets A, shows it, and queues its store. W1 ended after a later-started
   write, so F asks for a sync with `requested = 300`. Queue: `[L waiting][store B][store A][F's run]`.
4. t=2041: L sends its sync, stamped 2041, and stores B. Then F's two stores run: B, then A.
5. F's run re-reads: A held, `sync.at` 2041 > 300, so it is needless and ends.

Every tab stays on A until a later header; the key W2 saved shows its old value. The code before the batch ended the same way, so
this is not a regression, but it is R1-1's fault left in place in the ordinary two-tab arrangement. Whenever L's first sync was
answered before W2 committed, L waits out its throttle for up to 2 s, and any older result landing in that time is caught by this. The
specs miss it because no other tab syncs between the two.

*Fix (a few bytes):* no sync sent before the run can prove anything here, so let none end it:
```ts
void this.#refresh(tenantId, ['me'], 'event', Infinity);
```
`#sentSince(partition, Infinity)` is always false. The run sends exactly one sync, after `store A`, and does not loop.
*Test:* `setUp({ at: NOW - 500 })`; the rig's refresher calls `refresh(17, ['tenant'], 'leader')` and waits; `rig.another()` starts two
writes and lands P3, then P2; expect P3 held at the end. On 89fc90745 it ends on P2.

#### Minor

**R2-3. The profile save adopts a whole envelope but is not counted as an own write, so rule 2 does not see it.**
`client/projects/core/tellma-core/admin/src/me/tm-me-source.ts:186-198`. It is the only adopting writer that never calls `ɵwriting`
(the preferences, locale, zone and settings writers do), although the method's comment says such writers call it.
*Interleaving:* a profile save S starts, then a write-behind flush W. S commits (A), W commits (B). Both events arrive. W's result
lands: B is held and the event's run ends. S's slower answer then lands and lays its whole envelope, with the bag of A, over B. No
write is seen to end late, so nothing repairs it before the next header, and W's key shows its old value. The old code ended the same
way. Also, a profile save's own event that beats its answer costs a sync each time, since the run has no write to wait for.
*Fix:* `const end = tenantId === undefined ? () => undefined : refresher.ɵwriting(tenantId);` before the call, and `end()` in a
`finally`, as `tm-settings-save.ts:194-221` does. It is in the admin chunk, not the first frame. Whether that chunk has room needs a
build.

**R2-4. Deviation 1 says "one gap is left"; there are more, and its proposed spec sentences are too strong.**
`plans/platform-core/reviews/PC-FB62.md`, "Deviations and open choices", 1. Besides R2-1 and R2-2:
- *One swap is enough when the other write is not this tab's.* Own W1 commits (A), then another device's write (B). The events arrive
  B, A, before W1's result. A is adopted, the last test passes, the run ends on A. The old code synced, then stored A over the
  answer, so it was no better, but this needs neither of the other two conditions the text joins with "and".
- *Rule 3 covers only this tab's results.* L waits in the throttle, holding the lock. F's result A queues behind it. Another device
  commits B. L syncs and stores B, then F's store lays A over it. This also predates the batch. The window is up to 2 s.

*Fix:* reword the gap to cover both, and write "the results **that tab** has adopted" in the third sentence. The first sentence must
follow R2-1's fix ("while the tab has a write of its own in flight"). If the second gap should be closed, `adopt`'s store can re-read
`sync` under the lock and skip its write when `#sentSince(partition, <time of adoption>)`, then release and re-read `me` and
`settings`. That is right only together with rule 3, and it probably does not fit the first frame's remaining 0.06 KB.

### Interleavings checked that hold

One tab, two own writes, W1 started first ("e" events, "r" results):

| Commits | Order seen | Now | At 3558c68f6 |
|---|---|---|---|
| 1, 2 | e1 e2 r1 r2 | no sync, right | a sync |
| 1, 2 | e1 r1 e2 r2 | no sync, right | a sync |
| 1, 2 | e1 r1 r2 e2 | one sync, right (e2 is held already, so it replaces nothing) | a sync |
| 1, 2 | r1 r2 e1 e2 | one sync, right | one sync |
| 1, 2 | e1 e2 r2 r1, or e2 e1 r2 r1, or no events | one sync, repaired by rule 2 | older bag |
| 1, 2 | r2 r1 e2 | one sync, repaired | repaired |
| 2, 1 | e2 e1 r1 r2 | one sync, repaired by rules 1 and 3 | older bag |
| 2, 1 | e1 e2 r1 r2 | older bag: the known gap | older bag |

- **Three writes.** Ends 3-1-2, 2-1-3 and 2-3-1: every late end finds a higher number, the calls join one pending run, one sync.
- **Headers.** After the own result: held, nothing. Two results before the first header: one sync. A header is never replaced by an
  event or by another header.
- **Failed or cancelled writes.** `end()` runs in a `finally` in each of the four writers. A failed older write that ends last costs
  one sync that may not be needed. No case leaves the run waiting.
- **A write that never ends.** Each event or header run waits 2 s, then syncs. It cannot loop, since nothing is adopted.
- **Two tenants.** `#ended` is at least the highest number ended in the tenant, so a late end is never missed. The cost is a sync that
  was not needed when the later write was another tenant's. An adoption in tenant B gives tenant A's run one more turn, no more.
- **Leaving the tenant, `pagehide`, sign-out.** `ended()` throws on both sides of the wait and on every further turn, so the lock frees
  and the run is not joinable. A write that ends late in a tenant already left starts one background sync there, as an observed
  header already could. With no user, or after the app's end, `#partitionOf` returns null and nothing starts.
- **The repeated turn.** Each adoption queues its store before the run queues again, so a run needs a new adoption for each extra
  turn, and it stays joinable meanwhile. While own writes follow each other with no gap, a pending event run does not sync until the
  first pause; the old one synced after 2 to 4 s. Nothing in the app writes like that by itself (write-behind flushes are 10 s apart,
  locale writes queue), so it lasts only as long as the user keeps clicking. A `cold` run waits for no write, and ends early once
  another tab stored the launch documents.
- **Adoption during a sync in flight.** An older answer: the adopted result stays shown and is stored after it. Nothing is lost.
- **A sync per write.** Not found for the tab that writes, in the usual order.

### The simplifications

Each compared with what it replaced; no reachable change of behaviour.

- `#text`: the overlay holds only strings and `null`, and `null` is still told from absent. An inherited name such as `constructor`
  would now read as a function, but no such key passes the first-segment check, and the bag was read that way before.
- `#received`: an inherited or missing member never equals a string or `null`. `#settle` with no keys does nothing.
- `#tenant`, `#bag` and `utf8(text ?? '')`: the same.
- `#held`: the same names, empty and null tags still left out. `#wanted`: the same, since no caller passes an undefined value.
- `adopt`: the same members. The five locale preferences are still set by name, so one the result leaves out is cleared, and an
  absent tag leaves the held one. Still nothing is shown or stored with no envelope held.
- `ɵsignal`, `ɵcacheChanged`, the boundary's test and the empty sets now kept in `#writes`: the same.

### The tests

- **Rule 1:** "sync nothing when both events are observed before both results…" fails without it, and "hold both of a settings tag's
  events…" fails without its exception.
- **Rule 2:** the repair tests with the events P3, P2 and with none fail without it.
- **Rule 3:** the repair test with the events P2, P3 and the one with the commits in the other order fail without it (the older store
  lands on the answer).
- **Not covered:** a leader with no write of its own (R2-1), another tab's sync between a late result and its store (R2-2), a failed
  older write, two tenants. The first two need tests with their fixes.
- **Slow machines:** the new tests run on fake timers with in-memory locks and storage, so load does not move them. The two older
  IndexedDB tests use real timers and `vi.waitFor`'s default limit of 1 s; this batch did not change them.

### Not settled by reading

- How often events swap in production. The server sends each from its own request after its commit, with nothing ordering them.
- The bytes of the fixes to R2-1 and R2-2. Both are in the first frame, which has 0.06 KB left.

### Responses

**R2-1. Valid, fixed as suggested.** An event replaces the pending one only for `preferences`, and only while this tab has a write in
flight. The first interleaving has a test for each of `permissions` and `preferences`. The second has one with two tabs, each with
its own store over the one database. All three fail on
the reviewed code.

**R2-2. Valid, fixed as suggested.** The late end asks with `Infinity`. The two-tab test ends on P2 on the reviewed code. Another
test ends three writes in reverse, the last one failed, and sees one sync.

**R2-3. Valid, fixed.** The profile save is counted, and ended in a `finally`. Two tests cover a save that lands late and one that is
refused late; both fail on the reviewed code. The other callers of `adopt` (preferences, locale, zone, settings) already did it.

**R2-4. Valid, reworded.** Deviation 1 names all three gaps, and its sentences follow the code. The third gap is not closed: see
there.
