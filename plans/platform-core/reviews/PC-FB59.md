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
- 0031 §4.2: "While the error state shows, Save is not available."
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
4. Save turned off while the error state shows, in the page and in the picker's page.
5. The idle build of the launcher's index runs the registry's `visibleWhen` rules in every session, where only an open did.

## Review 1

### Findings

### Responses
