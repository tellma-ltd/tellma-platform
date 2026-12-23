# PC-FB59: Search page follow-ups and preloading

## Implementer notes

PC-FB59 is a fix batch of seven items: **PC-F359** to **PC-F362** (#133) and **PC-F363** to **PC-F365** (#139). Base
0ab0af48e. No item was dropped. No migration and no `docs/` file changed. ARCHITECTURE.md got the sentence
SPEC-AMENDMENTS.md words for the pager's chunk.

Every rule's tests were run against the old behaviour first, and failed there, unless a line below says otherwise.

### PC-F359: a declared `job` result kind

**What was wrong.** The server told the client that an action answers with "its own" result, a job's acceptance included. The
client then guessed: a body with a `jobId` started the job tracking. An action whose own answer carries a `jobId` was
tracked as a job it had not started.

**The fix.** `ClientActionResult.Job` is written for an action whose declared result type is `JobAccepted`, for entity and
API actions alike. The client's metadata takes `'job'`, and the one action runner (`tm-action-run.ts`) reads the kind
alone. The details page's action runner and the selection bar go through that runner, and read no body of their own. The
goldens were rewritten by their tool.

**Tests.** `ClientEntityModelTests` (four actions that start a job, and two whose own answer looks like one);
`tm-entity-actions.spec.ts`, `tm-details-actions.spec.ts` and `tm-search-bulk-bar.spec.ts`, each with a `find-job` action
whose body looks like a job and starts no tracking. On the server, 6 tests fail when every action is `own`; in the client, 5
fail on the old runner.

### PC-F360: page actions that do not work over the selection

**What was wrong.** They ran with no keys and no confirmation. A server's warning reached the user as a plain error, with no
way to go on.

**The fix.** The host runs them through `TmConfirmations`, as the selection's actions are. A confirmed warning runs the
action again with the keys. A decline ends it as `cancelled` and changes nothing.

**Tests.** `tm-search-bulk-bar.spec.ts`: a primary action and a menu action, each confirmed and run again; a decline.

### PC-F361: the drill-through crumb after paging and a reload

**What was wrong.** An entry the list pushed (a page change) dropped the drill's state, so after a reload the crumb forgot
the report. And Back was decided by the history's length alone, so a page further on would have stepped back into
the list itself.

**The fix.** Every entry of the list keeps `tmDrill`, and an entry the list pushed also has `back: false`. The crumb calls
`history.back()` only when the entry has no `back: false` and the tab can go back; otherwise it opens the stored URL.

**Tests.** `tm-search-list.spec.ts`: a push, a replace after it, a reload, the browser's Back, and a tab whose first entry
is the list, as a duplicated tab's or a new tab's can be. Acme's `report-journeys.spec.ts` drives it in the real browser with
a real reload. The browser-Back test passes on the old code too: it guards what must not change.

### PC-F362: a tree with no visible roots

**The fix.** A browse tree with no rows, whose reader holds a filtered Read, says "No items are visible in this tree." and
offers Switch to List. The cached access summary decides, so nothing more is requested, and no ancestor is named.

**Tests.** `tm-search-host-tree.spec.ts`: the grid, the tiles, a tree with inactive rows, the spoken text, the request
count, an unrestricted reader and a search. Acme's `entity-access.spec.ts` opens it as the restricted center reader and
switches to the list. That spec asserted "Nothing here yet" for this reader; it now asserts the new state.

### PC-F363: the launcher's index at idle

**The fix.** The panel's code builds the index once the browser is idle, and an open that comes first builds it at once.
Nothing joined the startup. The benchmark holds the median of twenty runs to the budget, where it held the fastest one, and
reports the first build in a fresh page apart.

**Tests.** `tm-launcher.spec.ts`: built at idle before any open; built once by an open that comes first; built again by
the next open, and not before, after a change of the registry, the pins, the recent pages or the language; nothing
after the panel is gone.

### PC-F364: the pager's download

**What was wrong.** The pager's code was asked for only once the details page ran, and a load that never settled
kept Refresh away for good.

**The fix.** The search page asks for it as it opens a row in the same tab, by the row or by its link. The details page
waits three seconds at most, then shows Refresh alone; a load that lands late still brings the pager, and a failed one
is tried again on the next record. A direct link asks for nothing.

**Tests.** `tm-search-host.spec.ts` (the load starts before a details page is up; not for a new tab, nor for a declared row
link; a failed load leaves the row opening); `tm-details-paging.spec.ts` (direct link, failed, hung and then late, two loads
and one pager); `tm-details-page-context.spec.ts` (the context's code late and failed: the page's identity, title, status and
visit are intact; this one guards what already worked); Acme's `details-paging.spec.ts` (the title, Refresh and the pager
stand while the record's read is held, and a direct link downloads no pager code).

### PC-F365: a rules loader with no usable rules

**What was wrong.** A loader that resolved to nothing, or to a module without a rules function, rendered the form as if there were
no rules.

**The fix.** That is a failed load now: the error state shows, and Try again loads the layout and the rules again. I also
found that Save stayed enabled on a new record while that error state showed, so a press could have written a record that no
rule had checked. Save is now off while the error state shows, in the page and in the picker's page.

**Tests.** `tm-details-host.spec.ts`: three kinds of empty answer, each with a second failure and then a recovery; and a new
record that cannot be saved until the rules have loaded.

### Deviations

1. The no-roots state uses the inbox icon, as the other empty states of a list with no rows do. Spec 0030 §5.3's table
   names no icon.
2. The state also shows, with its button, in a picker's page and with inactive rows included, and it takes the place of an
   entity's own `emptyKey`.
3. "The tab can go back" is read from the browser's Navigation API. A browser without it falls back on the history's
   length, which also counts the entries after this one. Spec 0034 §8.3 names no source.
4. Refresh waits three seconds at most for the pager's code. Spec 0031 §12.1 gives no figure.
5. A row that opens a link the entity declares (`rowLink`) starts no pager load, since the link may lead anywhere. If it
   leads to a details page, that page loads the pager itself.
6. The benchmark's figure is the median of twenty runs. The spec allows a median or an upper percentile.
7. One Arabic string beside the new ones was reworded to make room under the table's limit: "Delete … with everything
   under it?" now says "with the branches".

### Spec sentences to complete

SPEC-AMENDMENTS.md already holds the rows for all seven items. These would add to them:

- 0030 §5.3, the new row: "Icon: inbox. It shows in place of an entity's own empty message, in a picker too, and whether or
  not inactive rows are included."
- 0031 §12.1: "Refresh waits for the pager's code for three seconds at most. A load that lands later still shows the pager,
  and the next record that carries a search origin tries a failed load again."
- 0031 §12.1: "A row that opens a declared `rowLink` prefetches nothing."
- 0031 §4.2: "Save is not available until the layout and the declaration's rules have loaded, nor after they failed to. A failure
  that is not a lost module says that something went wrong, and is reported."
- 0034 §8.3: "Whether the tab can go back is the Navigation API's `canGoBack`, else a history longer than one entry."

### Older code simplified for its bytes

- The results region had three states for no rows (none yet, none match, no visible roots), each with its own template.
  They are one state now, which names its icon, heading, message and way out. The texts and controls are as they were.
- The state view reads its strings by key, where it held a signal for each.
- The toolbar's refused Create and a picker's New were two buttons with one face. They are one button now.
- A refused filter from code is reported from the state on screen, where the refusal was diagnosed a second time for it.
- The details controller lost four one-line loader wrappers and the pager's host method.

The shell's test tenant answered `/api/distribution-info` with an empty document. With the index built at idle, the Support
page's own rule now runs in tests that never open the launcher, threw on that document and added an error to one test's
list. The test tenant now says that support is off, as the other test tenants do. The real server always sends that field.

### Sizes

KB, compressed. No limit was raised. "Before" is 0ab0af48e, where `/details` was already over its limit; the trimmed base
is c1ef516cf, merged in.

| What | Limit | Before | After |
| --- | --- | --- | --- |
| `@tellma/core/details` | 30.5 | 30.58 (30.45 on the trimmed base) | 30.46 |
| `@tellma/core/details`, picker page | 2 | 1.76 | 1.73 |
| `@tellma/core/entity`, action runner | 1 | 0.98 | 0.87 |
| `@tellma/core/search` | 32.5 | 32.17 | 32.03 |
| `@tellma/core/search`, tree model | 4 | 3.95 | 3.98 |
| `@tellma/core/search`, return | 2 | 1.67 | 1.74 |
| Launcher panel | 10.5 | 10.05 | 10.09 |
| Arabic search strings | 3.5 | 3.48 | 3.50 (3581 of 3584 bytes) |
| Acme initial JavaScript | 260, warns at 244 | not measured | 243.87 |
| Acme search route | 122 | not measured | 121.73 |
| Acme details route | 94.5 | not measured | 86.10 |
| Acme first frame | 56.5 | not measured | 56.36 |
| Fixture build, search route | 121 | not measured | 120.88 |
| Fixture build, details route | 90 | not measured | 81.86 |

`/details` costs 0.01 KB over the trimmed base.

### The merge of the trimmed base

One file conflicted, `tm-details-controller.ts`, in three places where both sides had made the same simplification. The
trimmed base's form was kept (`#shown`, and `#recordName` returning its parts and text), and this batch's `ɵsavable` and its
status rule stay on top of it. With the offline string gone, the Arabic "not found" text went back to its first wording.

### Checks

The .NET checks ran before the trimmed base was merged, which brought no .NET file. The client checks ran on the merged tree.
After them only one unit spec (linted, typechecked and rerun), two browser specs and one golden changed.

| Check | Result |
| --- | --- |
| Solution build | Succeeded, no warnings |
| `dotnet format` on the changed files | Clean |
| `Tellma.Core.Tests` | 7983 passed, 2 skipped |
| `Tellma.Distro.Acme.Web.Tests` | 80 passed, **1 failed**, the base's own (below) |
| Client lint, `typecheck`, `typecheck:emitted`, build, `size:check`, `api:check` | Clean |
| `lint:test` | 624 passed |
| `core` unit tests, in full | 5305 passed, **17 failed** under load (below) |
| `locale-ar` unit tests | Passed |
| `module-gl` and `core-testing` unit tests (before the merge) | 12 and 95 passed |
| Acme client lint, unit tests (42), Release build | Clean, within every budget |
| Acme browser specs, en and ar, SQL Server container | See below |
| The launcher's index benchmark, on the showcase's production build | Passed, Chromium |

**The base's own failure.** `WireSnapshotTests.The_development_openapi_document_matches_its_snapshot` fails without this batch
too: `web.json` was not rewritten when 56f78b742 changed an XML comment. It is left alone here.

**The 17 failures** never came in one clean full run; the machine was at full load throughout. One was an assertion of this
batch's own (the no-roots test counted unrelated background calls) and is fixed. The other 16 were timeouts or speed limits.
Their files were rerun in one small group: 432 passed and 3 timed out. The three files of those (`tm-tenant-shell`,
`tm-report-studio`, `tm-report-parameter-field`) then passed, each run alone.

**The browser specs.** `entity-access`, `details-paging`, `report-journeys`, `search-page`, `entity-picker`, `centers`, `launcher`
and `page-state-return` ran together: 70 passed and 5 failed.

- Two failures (one test, both languages) were this batch's pager test, which waited for a service worker it blocks itself.
  It now signs in without that wait.
- Two (one test, both languages) were this batch's drill-through test, which expected a second page of a 29-row list. It now
  drills to the seed's active customers, more than one page of them.
- One, the restricted reader's tree in Arabic, timed out waiting for the tree's read. No cause was found; it passed in the
  rerun with no change, so it is put down to load.

The first three specs were then rerun in full: 33 passed, 1 skipped. `search-geometry`: 54 passed.

**Not run.** The integration tests (no integration class reads an action's result kind); Firefox and WebKit; the performance
gates in the Acme suite (`launcher-perf`, `launcher-hang`); the rest of the browser suite. The browser tests were not run
against the old code, so for them no failing run was seen; the unit tests of the same rules were seen to fail.

### What to examine hardest

1. The crumb's choice between Back and the stored URL (`tm-search-host.ts`), above all after a duplicated tab or a restored
   session.
2. The no-roots state trusts the cached access summary. A stale one shows the wrong sentence, never a wrong row.
3. The merged no-rows state in the host: the three former states' texts, buttons and spoken words should be unchanged.
4. Save turned off until the layout and the rules are in, in the page and in the picker's page.
5. The idle build of the launcher's index runs the registry's `visibleWhen` rules in every session, where only an open did.

## Review 1

### Findings

Range `c1ef516cf..43ca76c98`, reviewed by reading only (D-424). Nothing was built or run. CI skipped this branch's push
(run 51361240247), so the check table above is the only evidence that the tests ran.

**Verdict: fix the major, then land. 0 blocking, 1 major, 5 minor.**

#### R1-1 (major): Save still runs without the declaration's rules while they load, and again after Try again

`client/projects/core/tellma-core/details/src/tm-details-controller.ts:579` (`ɵsavable`), with `:561-572` (`status`),
`:1236-1241` (`refresh`) and `:1194` (`save`).

- **What happens.** `ɵsavable` turns Save off only while `status()` is `error`. `status()` never looks at the layout: a
  record that has landed is `ready` while `#layout()` is still `null`. Until the rules land, the record's form holds the
  platform's rules alone (`tm-details-record.ts:443`), and nothing in `tm-details-save.ts` waits for the layout. So Save,
  `Mod+S` and the picker's Save are on, and the write goes out unchecked by the rules.
- **Which records.** Those that hold something to write before the layout renders: a resumed create or edit draft, a
  clone, and a picker's new record seeded with the typed text. A plain new record can pass too, when the platform's own
  rules accept its defaults.
- **Scenario 1, the first load.** Acme's customer declares `validate: () => import('./customers/customer-rules')`. The tab
  resumes a draft of a corporate customer with no credit limit, on a slow network. The band is empty, Save is on, and
  `Mod+S` writes the customer that `customerRules` refuses.
- **Scenario 2, the retry this batch adds.** The rules fail, the error state shows and Save is off. Try again calls
  `refresh()`, which clears `#layoutFailure` before `#loadLayout` ends. Save comes back on for the whole of the second
  load, with still no rules.
- **Against.** The ruling on #72 item 37 says "Never proceed as if missing validation rules had passed". The first load
  had this hole before the batch, but PC-F365 claims to close it, and `ɵsavable`'s comment says so.
- **Tests.** `tm-details-host.spec.ts` "saves no new record whose declaration's rules did not load…" checks Save only in the
  settled error state, then waits for `ready` and the layout. It passes with both holes open.
- **Fix.** Require `this.#layout() !== null` in `ɵsavable`. Keep the `status()` test, since a layout that changes and then
  fails leaves the old one in `#layout`. Add a test that holds the `validate` promise on a resumed draft or a clone, and
  one that holds it after Try again: Save is disabled, `save()` answers `false` and no `customers/save` is sent. `/details`
  has 0.04 KB left, so check its size.

#### R1-2 (minor): an earlier load's three-second timer ends a later load's wait

`tm-details-controller.ts:1894-1896`.

`setTimeout(settle, PAGER_WAIT_MS)` is never cleared, and `settle` belongs to no load in particular. Scenario: the load
for record A fails after 1 s, and Back or Forward shows record B on the same page at 1.5 s, which loads again. A's timer
fires at 3 s and clears `ɵpagerLoading` while B's load runs. Refresh shows alone and the pager then arrives beside it,
which the wait exists to prevent. A third record in that gap also starts a third load. It is rare and harms nothing else.
Fix: keep the timer's id and clear it in `settle`. The spec has no test of a failed load followed by a slow one.

#### R1-3 (minor): the pager's browser test counts downloads it may not have read yet

`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/details-paging.spec.ts`, `expect(pagers).toHaveLength(1)` in "comes with
a row the search page opens…".

`pagers` is filled after `response.text()` answers, which is a separate round trip from the chunk running in the page. The
direct-link half awaits `Promise.all(reads)` first; this half does not, although the comment on `reads` says that the last
check waits for every one. On a slow runner the pager can be on screen while its body is still being read, and the count is 0.
CI fails a run on a flaky test. Fix: `await Promise.all(reads)` before the count, or `expect.poll(() => pagers.length)`.

The test also passes without the prefetch, since the details page would load the pager itself. That is acceptable: the
unit test in `tm-search-host.spec.ts` ("starts loading as a row opens…") holds that rule.

#### R1-4 (minor): the crumb's path without the Navigation API has no test

`client/projects/core/tellma-core/search/src/tm-search-host.ts:2444`; `tm-search-list.spec.ts:107` (`tabGoesBack`).

Every test that clicks a crumb with a drill now stubs `navigation.canGoBack`, so nothing runs `history.length > 1`. The
code treats Safari before 26.2 as supported (`tm-shell-history.ts:19`), and unit tests run in Chromium alone. If that branch
broke, the crumb would do nothing or always push in those browsers, and no test would say so. Fix: one test with
`window.navigation` undefined, where a drill's own entry steps back once and a pushed entry opens `fromUrl`.

#### R1-5 (minor): rules that are missing tell an online user "You're offline", and nobody else hears of it

`tm-details-controller.ts:1701` and `:1715`.

A module without a rules function is a distribution's bug, not a lost connection. It takes the `offline` kind, whose
view reads "You're offline / Check your connection, then try again." (`tm-error-presenter.spec.ts:247`). Try again
can never help, and no telemetry is sent, so the fault shows only as a user's report about their network. The ruling
asks for "an explicit error". Fix: report the thrown error through `TmTelemetry.error`, and use a kind whose words fit
if the size allows. If it does not, record the wording as a deviation.

#### R1-6 (minor): a TSDoc comment cites a spec

`client/projects/core/tellma-core/search/src/tm-search-return.ts`, the comment on `open()`: "(spec 0031 §12.1)".

AGENTS.md and PLAN.md §7.1 item 5 allow spec references in inline comments only. It is the one such line this range adds.
Fix: move the reference to an inline comment in the body.

#### Checked, with no finding

- **PC-F359.** Every `JobAccepted` operation in `src/` (run-now, the exports and the import, child and report exports) is
  `job` in the goldens, and no other action is. `tm-action-run.ts` is the only reader of an action's result kind; the
  export, import and report-export flows call their routes directly and always start a job. No action answers a job only
  sometimes: the result type decides both the 202 and the kind. While a deploy is under way, a client and a server of
  different versions show such an action as finished, with no job toast. The job still runs. The ruling accepts that.
- **PC-F360.** The second run has the same context and no ids, with the confirmed keys. A decline or Escape answers
  `cancelled`. A lost outcome goes to the presenter with no retry, as before. The dialog closes on a history move, which
  counts as a decline.
- **PC-F361.** A push adds `back: false`, a replace keeps it, and a bare link gets no state. A write that replaces a push
  still under way reads the drill's own entry, which is right, as no entry was added. A trimmed or first entry has
  `canGoBack` false and opens `fromUrl`. No path was found that leaves the app or lands on another page's entry.
- **PC-F362.** The state needs a landed browse read, which a filter, a tab with a filter or a search never makes, and a
  filtered `Read`. A restricted reader of a truly empty tree sees it too, as spec 0030 §5.3's row says. Deviation 2 is
  right: `emptyKey` belongs to the "no data" row, and this is a row of its own.
- **The Arabic timeout.** The new click writes the reader's list preference, and a stored one would make the next run's
  tree read never happen. The writes are held before the app loads and aborted after the page leaves (`holdUserWrites`,
  `leaveHeldWrites`), so that way is closed. Reading found no other. The page watch should decide if it happens again.
- **PC-F363.** The build is one task of about the cold figure, off the startup. A change makes the computed stale and the
  next open rebuilds it. A `visibleWhen` that throws is caught and reported once.
- **PC-F364.** The prefetch's rejection is caught, so it cannot reach the error handler. New tabs and `rowLink` start none.
  Reports and dashboards, whose compact header has no pager, do fetch it; spec 0031 §12's wording allows that.
- **The merge and the simplified code.** The three conflicts keep the base's form with this batch's changes. The merged
  no-rows state, the Create button (a picker has no selection bar, so `selecting()` changes nothing there) and the
  `invalid-code` event behave as before.

### Responses

All six are fixed. Each new test was run against the code as reviewed and seen to fail there, except those named as guards.

**R1-1 (major): fixed.** `ɵsavable` now needs the layout, which is set only with the rules beside it. The toolbar's Save, `Mod+S`,
`save()` and the picker's Save all read it. One change to the fix proposed: a failed load now clears `#layout`, so a layout that
loaded before a failure does not hold Save on during the next load either. With that, the `status()` test in `ɵsavable` could
never decide anything (a landed record in edit or create mode shows the error state for a failed layout load alone), so it is gone.
What was checked to lose nothing: a declaration without `validate` whose layout is a component renders at once, and Save with it;
one whose layout is lazy gets Save as the layout renders; view mode never had it. Every details spec passes unchanged.
Tests: `tm-details-host.spec.ts` holds the rules of an edited clone on the first load and again after Try again: Save is disabled, the
page action does not run, `save()` answers `false`, and nothing is sent. Once the rules land the edit is still there, a value they
refuse is not written, and one they take is. `tm-details-picker-page.spec.ts` does the same for the picker's Save, over a layout
still loading.

**R1-2: fixed.** Each load clears its own timer as it settles, and ends only its own wait. That also covers a case the finding does not
name: a load that fails after its three seconds, while the next one runs. `tm-details-paging.spec.ts` has both. A third test, a late load
that brings the pager while the next one still runs, is a guard.

**R1-3: fixed.** The test awaits the reads before the count.

**R1-4: fixed.** `tm-search-list.spec.ts` runs the crumb with `window.navigation` undefined: the drill's own entry steps back once, a pushed
entry opens the source page, and so does a tab's only entry. The code was right, so they pass on it. With the length's comparison
turned round, the first and the third fail.

**R1-5: fixed.** A failure that is no lost module (`ɵtmRetryInPlace` decides, as it does for Try again) takes the `server` kind, whose existing
words are "Something went wrong" with Try again, and goes to `TmTelemetry.error`. A lost module keeps `offline`, as spec 0024 §4.4
has it, and is not reported. No string was added. Two older tests that reject with an error of their own were called "shows the
offline state…"; they never read its words, and are now called "shows the error state…". Their assertions stand.

**R1-6: fixed.** The reference is an inline comment in the body of `open()`.

### The merge of PC-FB56 (78119d501)

One conflict, in `tm-details-controller.ts`: the import lines. PC-FB56's are kept, less `TmDetailsPagingHost`, whose only reader this batch
had folded into the pager's load. Git joined the rest, and it was read through afterwards:

- PC-FB56's rules stand unchanged in the record, the context and the draft writer: a working copy that differs, a held cell, and
  a picked file not stored yet all count as unsaved, and only the first two write a draft.
- Its shared forms (`#gone`, `scrollTo`, `#leaveClean`, `tmPresentError`, `enroll`) are the only ones. This batch's `ɵsavable`, layout
  failure and pager load sit beside them.
- The securable in `tm-search-host-tree.spec.ts` got the now required `hasDirectGrant`.
- No golden needed regenerating: `api:check` and the snapshot tests pass on the merged files.

### Sizes on the merged tree

KB, compressed. No limit was raised.

| What | Limit | Now |
| --- | --- | --- |
| `@tellma/core` | 58 | 57.82 |
| `@tellma/core/details` | 30.5 | 30.49 (31,225 of 31,232 bytes) |
| `/details`, save and draft chunks | 7, 2.5 | 6.98, 2.01 |
| `@tellma/core/search` | 32.5 | 32.03 |
| `/attention-rows`, `/drafts` | 7.5, 1.5 | 7.49, 1.46 |
| Grid engine | 15.04 | 15.01 |
| Acme initial JavaScript | 260, warns at 244 | 243.86 |
| Acme search route, details route, first frame | 122, 94.5, 56.5 | 121.77, 86.21, 56.47 |
| Fixture build: search route, details route, first frame | 121, 90, 56 | 120.89, 81.97, 55.78 |

The fixes cost `/details` 34 bytes after two older forms were shortened (`error`, and the pager's construction). **Seven bytes are left**, so
the next change to it must recover its own.

### Checks on the merged tree

| Check | Result |
| --- | --- |
| Solution build; `dotnet format` on the changed files | 0 warnings; clean |
| `Tellma.Core.Tests` | 8010 passed, 2 skipped |
| `Tellma.Core.Abstractions.Tests`, `Tellma.Core.AspNetCore.Tests` | 1093 and 1220 passed |
| `Tellma.Distro.Acme.Web.Tests` | 81 passed, the API snapshot among them |
| Client lint, both typechecks, build, `size:check`, `api:check` | Clean |
| `lint:test` | 624 passed |
| The `core` specs of details, search, entity, shell, drafts and errors | 1949 passed at the first run |
| Acme client unit tests, lint; the Acme Release publish | 42 passed, clean; 0 errors, 0 warnings |
| Browser, Chromium, en and ar, on a container: `details-paging`, `report-journeys`, `entity-access`, `details-draft`, `search-page` | 47 passed, 1 skipped, at the first run |

The unit and browser runs used two workers.

**Not run on the merged tree:** the other `core` specs (dashboards, reports, the studio, admin, attention and the rest) and the other
client projects' unit tests; the integration tests; `Tellma.Core.Testing.Tests`; the rest of the browser suite, Firefox and WebKit; the
performance gates.
