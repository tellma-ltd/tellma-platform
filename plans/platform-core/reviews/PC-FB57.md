# PC-FB57: Direct grants and realtime recovery

## Implementer notes

PC-FB57 is a fix batch of two items, built in the order **PC-F348** (#118, ruling 71.15, the part that was left)
and **PC-F349** (#129, rulings 72.34 and 72.31), a commit each, then two that
fix what the checks found and this file's. Base 30689e7e8. No item was dropped. No migration
and no `docs/` file changed. ARCHITECTURE.md needed no change.

### PC-F348: the client could not tell a grant of the user's own from its owner's

**What was wrong.** A user may hold a child entity, such as invoice lines, only through its owner. A query over the
child may then read the owner's columns as a query over the owner would. The server's traversal rule knew this. The
access summary did not say it, so the client always took the stricter reading and offered fewer of the owner's
columns than the server would have answered.

**The server.** `DirectGrants.Any` (`src/core/Tellma.Core/Access/DirectGrants.cs`) is the one definition of a direct
grant: one that names the resource itself, or the wildcard. `QueryTraversalRule` and `MeEnvelope` both call it.
`SecurableSummary` gains `HasDirectGrant`. The summary still carries no filter text, and the server still decides
every query.

**The client.** `TmEntityModel.reachable` treats the owner of a child root as a root while the hold on the child is
not direct, up a chain of owners, until the first navigation that is not one. With a direct grant the normal rule
applies. A summary with no `hasDirectGrant` counts as direct, which is the stricter reading.

**Tests.** One table, `client/projects/core/tellma-core/src/entity/owner-path-cases.json`, holds ten cases:
the owner alone, the child alone and both, each filtered and not, and the wildcard, with `Invoice.PostingDate` among
the paths. `OwnerPathCasesTests` runs it against the server's rule and `tm-permissions.spec.ts` against the client's,
so the two cannot drift. Since review 1 the table also holds a chain of owners, three levels deep, with
14 cases of its own.

**A regression I made and fixed.** `TmPermissions.reachable` first read the user's grants directly, where it had
asked `can()` before. In the app the two agree. Three Acme client tests grant access by stubbing `can()`, so they lost
their columns: the credit limit cell, the customer's contacts and the invoice's lines. Now `can()` alone decides
whether the user reads an entity, and the summary only says how. The library's own tests had missed it, so
`tm-permissions.spec.ts` gained a case for it. I ran the Acme client's tests late; earlier they would have shown it
at once.

**Stale expectations, also found late.** The full server suite showed five tests that write the old format number or
the old route fingerprints. The numbers and the two route goldens now follow the new shape. Only the three routes
that return `MeResult` changed their fingerprints.

### PC-F349: realtime and the entry points stayed lost after one failed load

**What was wrong.** A failed load of `/realtime` was never tried again while the tab led. The leader, `/updates` and
`/recents` were tried again only when a navigation ended. Neither retry could work anyway: a browser keeps a module
that failed as failed, and answers the next import of the same address without a request.

**What a retry can and cannot recover.** Measured in Chromium 149, Firefox 151 and WebKit 26.5, for a dropped
connection and for a 503. All three behave alike.

| Lost file | Recovers in the same document? |
|---|---|
| The entry point's own file | Yes, imported under another address (`file.js#1`). The fragment is not sent, so the server, the HTTP cache and the service worker see the same file |
| A file the entry point itself imports | No. The entry point names it by the address that failed, so only a new document helps |
| The entry point, when other code imports it plainly by its failed address, as the launcher does with `/recents` | Not for that code, until a new document |

In the Acme build, `/leader` and `/realtime` import only the main file, so they recover in full. `/updates` also
imports one small shared file: if that one is lost, its attempts go on failing until a new document.

**The fix.** Two helpers, in the first bundle because a chunk of their own would be lost to the same outage:

- `tmReimport` (`src/app/tm-reimport.ts`) imports normally first. After a failure it imports the same file under a
  new fragment, and accepts the module only if it exports the expected name.
- `tmLoadRetry` (`src/app/tm-load-retry.ts`) tries at once, then after 2 s, doubling to 5 minutes, each ±20 %. It
  tries at once when the server becomes reachable, and the waits start over. The timer is set only between attempts,
  so two never overlap. A failure is reported once, until one of another kind follows (review 1).

The startup uses them for the three entry points: the end of a navigation cuts a wait short, and the app's teardown
ends the attempts. The leader uses them for `/realtime`: a follower's probe cuts a wait short, and the attempts end
with the leadership, or when realtime goes off.

**Status and polling** needed no new code. The hub stays `connecting`, so the bell shows "Live updates paused" after
5 s and the leader polls after 60 s. The hub connection's own backoff already met the ruling.

**Icons (72.31).** The lazy `inbox` registration replaced a feature's own icon of that name. It now registers only
when the app has none. The panels' second registration of `check-check` is gone, since the first frame's set holds
it. `platform-icons.ts` now holds only the names the first frame draws.

**Tests.** `tm-load-retry.spec.ts` and `tm-reimport.spec.ts` are new. `tm-leadership.spec.ts`,
`provide-tellma.spec.ts` and `tm-attention-panels.spec.ts` gained cases. The browser spec
`realtime-recovery.spec.ts` blocks the real built file, sees more than three failed requests, gives it back, and
checks that the tab connects in the same document. It does so for `/leader` and for `/realtime`, in both languages
and in Firefox and WebKit.

### Savings

The new code put three limits over: `/leader` (4.14 of 4.1), the first frame (56.51 of 56.5) and Acme `initialJs`
(244.08, over its warning at 244). No limit was raised. What paid for it:

- **`tm-leader-election.ts`.** A term's `ended` flag went, since it always equalled "no longer the current term".
  The failed-start path now calls `#end`. The poll rule both files held is one function, `tmPollWhile`.
- **`tm-leadership.ts`.** The hub sink's guards share one wrapper, and two payload checks are shorter.
- **Error texts for developers.** Five messages keep the fault in production and give their advice only in
  development: `TmClientMetadataStore.get`, the client store's missing format, `#loadCalendar`, and two in
  `tm-keys.ts`.
- **`tm-http-api.ts` and `tm-support.ts`** use the shared `tmLoadOnce` instead of a copy.

### Deviations and values chosen

- **The `me` format version is 3**, not the 2 that spec 0016 §3.4 names. An earlier rename had already taken 2.
- **The waits** (2 s, doubling, 5 minutes, ±20 %, starting over when the server becomes reachable) are my choice:
  the specs say only "capped exponential backoff and jitter".
- **A later attempt may send two requests**: the plain import first, then the fragment's. In the three engines
  measured the plain one sends nothing once it has failed.
- **Nine names left `platform-icons.ts`**: `chevron-first`, `chevron-last`, `chevron-left`, `chevron-right`,
  `log-in`, `panel-left-close`, `panel-left-open`, `redo` and `undo`. No code in this repository draws them by name.
  A distribution elsewhere that does must register them in its feature's `icons`.
- **An entry point whose shared file is lost** goes on trying, every 5 minutes at the most. (Since review 1 a repeated failure is
  reported once, and nothing is tried with no server in reach.)

### Spec sentences to complete

| Spec | Sentence |
|---|---|
| 0016 §3.4 | `FormatVersion = 3`. The amendment that says 2 needs the same change. |
| 0025 §7.2 | Give the waits: 2 s, doubling to 5 minutes, ±20 %, starting over when the server becomes reachable. |
| 0025 §7.2 | A retry imports the file under an address with a fragment. A lost file that the entry point imports needs a new document. |
| 0025 §8.1 | The same waits hold for `/realtime`, and the attempts end with the leadership or when realtime goes off. |
| 0024 §2.2 | A distribution that draws a name outside the first frame's set registers it in its feature's `icons`. |

### Tests seen failing first

- **PC-F348, server.** With "direct" read as "any grant", 4 of 31 tests failed.
- **PC-F348, client.** 3 tests failed with the walk up the owners removed, and 8 with `hasDirectGrant` ignored.
- **PC-F349.** With five rules broken at once (no attempt when the server becomes reachable, no fragment, no check
  before registering `inbox`, no end with the leadership, no end with the app), 10 tests failed, at least one for
  each rule.
- **The regression.** The new case in `tm-permissions.spec.ts` failed on the code before its fix.
- **Not seen failing:** the browser spec was not run against a build without the fix.

### Sizes, KB gzip

| Measure | Before | After | Limit |
|---|---|---|---|
| Acme `initialJs` | 243.89 | 243.79 | warns at 244 |
| Acme first frame | 56.36 | 56.38 | 56.5 |
| Acme `searchRoute` | 121.79 | 121.80 | 122 |
| Acme `detailsRoute` | 94.13 | 94.12 | 94.5 |
| `@tellma/core` | 57.91 | 57.78 | 58 |
| `@tellma/core`, the cap at gzip 9 | 57.82 | 57.69 | 58 |
| `@tellma/core`, `tm-entity-model` chunk | 2.18 | 2.26 | 2.5 |
| `/leader` | 4.10 | 4.08 | 4.1 |
| `/attention` | 6.08 | 6.10 | 6.5 |
| `/attention`, panels chunk | 10.06 | 9.99 | 10.5 |
| `@tellma/core-ui/keys` | 1.56 | 1.40 | 2 |
| Boot script template | not touched | not touched | 3.15 |

No limit was raised. The other measured parts did not move by more than 0.01.

### Checks

"Final tree" means the code with the regression fixed. The server code did not change after its runs, apart from test
files named below.

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | Succeeded, 0 warnings. Before the regression's fix, which is client code. |
| `dotnet format --verify-no-changes`, this batch's C# files | Clean, final tree |
| `Tellma.Core.Tests` in full | 7,957 tests, 6 failed, 2 skipped. Five were the stale expectations, fixed; their classes then passed. One `BoundedPartStreamTests` CPU-cost test failed under load and passed alone. The full run was not repeated. |
| Abstractions, AspNetCore, Mcp and Acme.Web unit tests | 1,093, 1,214, 176 and 81 passed |
| `UserSelfServiceTests` and `QueryOperationTests`, SQL Server in a container | 26 passed |
| Client `lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | Passed, final tree |
| `lint:test` | 624 passed, final tree |
| `core` unit tests in full | Final tree: 5,272 of 5,275 passed. Three real-time waits failed with a publish and other agents running: `tm-notification-settings`, `tm-report-studio` and `tm-search-host`. Each file passed alone (42, 55 and 151). |
| `core-ui` unit tests in full | 2,903 passed. Not repeated after the regression's fix, which does not touch `core-ui`. |
| Acme client lint and unit tests | Clean; 42 passed, final tree |
| Acme Release publish with its budgets | 0 errors, 0 warnings, final tree |
| `realtime-recovery`, `chunk-retry`, `recovery-reload` and `hub-hang` in chromium, chromium-ar, firefox and webkit | 24 passed, before the regression's fix |
| The attention, leader, multi-tab, updates, sign-out and recovery browser specs in chromium and chromium-ar | Final tree: 127 tests, 115 passed, 8 skipped, 4 failed (below) |

**The four browser failures**

| Test | On this branch, repeated | On the base commit |
|---|---|---|
| `attention-assignments`: the launcher finds the Assignments page (en and ar, two of the four) | Fails in 5 of 6 | Fails in 6 of 6 |
| `multi-tab`: an administrator's change of a user's pinned bar | Fails in 3 of 3, then 8 of 8 | Fails in 3 of 3 |
| `realtime-recovery`: the leader election's file (chromium) | Both of its tests passed, 12 of 12 | The spec is new |

- **The launcher test** clicks through while the service worker is installing. The page's chunk requests then go
  unanswered for over 5 s, longer than the test waits. Both trees show it.
- **The pinned bar test** expects one sync. The base sent 2, 3 and 3. This branch sent 4 and 4 in one run and 2 in all
  five repeats that got that far; its other failures were timeouts and once a bar that was not hidden. I did not find
  the cause of the extra syncs. It is not this batch's, since the base has them. (Settled in review 1: my parallel
  repeats disturbed each other.)
- **The recovery test** missed the 5 s wait for the page's heading, before it reached what it tests.

**Not run:** the full browser battery; the attention, leader and multi-tab specs in firefox and webkit; the tests
tagged `@perf`; `hidden-leader-soak`; the integration suites other than the two classes above.

### Left in the worktree

The failed Acme run wrote six screenshots, in `.vitest-attachments/`, `src/app/customers/__screenshots__/` and
`src/app/invoices/__screenshots__/` under `distributions/acme/src/Tellma.Distro.Acme.Client/`. Their removal was
refused by a safety check and is the owner's to decide. They are untracked and in no commit. `client/.gitignore`
ignores both kinds of folder; Acme's client has no such rule, so a failed run there always leaves them to be seen.

### What to examine hardest

1. `tmReimport` reads the address from the loader's own source text, as the build wrote it. The browser spec proves it
   on the Release build. A change of bundler could break it, and the name check then keeps the old failure.
2. `tm-leader-election.ts` without the `ended` flag: `#end` clears the current term first, and is only ever called with
   the current term.
3. What `tm-load-retry.ts` counts as another kind of failure: the error's text without the retry's fragment.
4. The nine icon names removed.

## Review 1

### Findings

Read only: nothing was built or run. 0 blocking, 0 major, 6 minor. `F` is `client/projects/core/tellma-core`.

**R1-1 (minor). A load of `/updates` that recovers on the second ask turns the recovery reload into the offline view.**
`F/src/app/tm-chunk-recovery.ts:119`. `tmUpdatesLostInReach` asks for the update service again and reads a success as
"its code was not lost". That held while a second import of a failed module always failed. With `tmReimport`, each ask
is a real request at a new address, so it can now succeed.
*Case:* on a page a worker controls, a route's chunk is lost and `check()` answers `unreachable` because both requests
of its load of `/updates` failed. The loss then ends, so the ask at line 119 succeeds and `lost` is false. The page
shows `offline` although the worker was never asked, where the base commit reloaded. It needs the loss to end between
the two asks, and Try again then gets a real answer, hence minor.
*Fix:* when the second ask succeeds, call `check()` again and act on that answer. Add a test whose load fails once and
then succeeds; the cases in `tm-chunk-recovery.spec.ts` only have loads that always fail or always succeed.

**R1-2 (minor). The attempts go on, and are reported, while the browser is offline, and for ever when a shared file is
lost.** `F/src/app/tm-load-retry.ts:54-61`. `online()` only cuts a wait short; it never holds an attempt back. Every
failure calls `TmTelemetry.error`, which adds a record before any throttle (`F/src/observe/tm-error-capture.ts`,
`capture`), and a tab keeps 50 (`RECORDS`, line 66).
*Case:* a tab whose `/updates` lost its shared file, which the notes say cannot recover in the document, adds about 12
records an hour at the 5-minute cap. After a working day the support dump holds little but this one failure, and the
errors a user reports have been pushed out. The relay's throttle limits what is sent, not what is kept.
*Fix:* report the first failure of a run of failures and not the repeats, starting over when the server becomes
reachable. Optionally hold the attempts while `online()` is false, since its return already starts one.

**R1-3 (minor). A load that fails after the app has ended rejects with nobody to catch it.**
`F/src/app/tm-load-retry.ts:61`. The last `.catch` resolves `TmTelemetry` from the injector at the time of the failure.
A destroyed injector throws from `get`, so the handler itself rejects.
*Case:* the app is torn down while an attempt is in flight, and the import then fails. In a unit test run that is an
unhandled rejection, which fails the run at a place that has nothing to do with it. `stop()` does not help: it prevents
the next attempt, not this report.
*Fix:* resolve the telemetry at the top of `tmLoadRetry`, beside `online`, and report nothing once stopped. The teardown
test should also cover an attempt in flight that fails after the app ends.

**R1-4 (minor). The recovery browser spec waits too briefly for its page.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/realtime-recovery.spec.ts:94`. Every chunk passes through the
test's own process (`route.fetch`, line 60), and the heading has only Chromium's default 5 s; Firefox and WebKit have
15 s (`playwright.config.ts:116,123`). The notes record this wait being missed once already.
`chunk-retry.spec.ts:209-210` allows 20 s for the same reason.
*Fix:* `toBeVisible({ timeout: 20_000 })`, with the same comment. The two polls may take 30 s and 45 s, together more
than the test's 60 s, so give the test a longer timeout as well.

**R1-5 (minor). No server test covers a chain of owners.** `F/src/entity/owner-path-cases.json` and
`OwnerPathCasesTests`. The shared table exists so that the client's rule and the server's cannot drift, but it has no
chain; only `tm-permissions.spec.ts:356` tests one. By reading, the two rules agree on a chain today.
*Case:* a change that stops the server's walk after one owner passes every test, and the client then offers columns that
the server refuses with 403.
*Fix:* add a chain to the server's tests, in the shared table if the fixture model can hold one.

**R1-6 (minor, older than this batch). The launcher test starts before the app is warm.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/attention-assignments.spec.ts:256-266`. It opens `/1`, presses the
shortcut and clicks an option while the service worker is still installing, with the default 5 s for the page to open. It
does not call `warmUp`, as `multi-tab.spec.ts:689` does. The notes' account, chunk requests unanswered for over 5 s, fits
this. It reads as a race in the test and not a product defect, but only a run can prove it.
*Fix:* `await warmUp(page, '/1')` in place of the `goto`. If the test then passes, the cause is confirmed. The delay a
first visit sees is worth a measurement of its own.

**Not settled by reading: the pinned bar test** (`multi-tab.spec.ts:659`, fails on the base too). I found no cause for
the extra syncs, so whether it is a defect or a race is open. One lead: `refresherSettled` (`support/tabs.ts:286-312`)
says its 2.5 s of quiet is longer than the refresher waits, but an event with no value waits up to 10 s
(`tm-cache-refresher.ts:498`), so an earlier change's sync could land in the recorded window. I did not establish that
such an event is sent here. To settle it, record the trigger and the page of each sync: `event` or `leader` for a change
made before the window means a race, while two syncs for the one delete mean a defect in the refresher.

**Checked, with no finding.** `reachable` against `QueryTraversalRule` for the wildcard, filtered grants, implied reads,
non-owner steps, blobs, the system user and a summary without the field; `hasDirectGrant` tells callers only about their
own grants; the format change and old and new copies side by side; overlapping and late loads; the fragment under the
service worker, which matches by path; the election without `ended`; the nine icon names. The browser spec would fail
without the fix, since one lost load made one request before it.

### Responses

All six are fixed. Each new test was seen failing on the code before its fix, unless its answer says otherwise.

**R1-1, fixed.** `tmChunkFailure` now asks for the update service's chunk before it asks for the check, and remembers
whether that ask lost it. A loss counts even when the check then gets the chunk. So an `unreachable` answer beside a
lost chunk leads to the probe past the worker, and to the reload, as on the base commit. `none` reloads too, and `ready`
shows `client-outdated`. This differs from the fix suggested, which would ask the check twice: here it is asked once,
and `unreachable` from the recovered check does not stop the reload when the probe reaches the server. Three cases in
`tm-chunk-recovery.spec.ts` have a load that fails once and then succeeds.

**R1-2, fixed.** With no server in reach (`TmApi.online`, which covers the browser being offline and a server that does
not answer) no retry runs, neither when its wait ends nor on a nudge. The server's return starts one at once. A failure
is reported once, until the file loads or a failure of another kind follows. The kind is the error's text without the
fragment that a retry adds to the address. Attempts go on as before while the server is in reach.
*One exception, on purpose:* the very first load runs even when offline. An app opened offline is served by the service
worker, which holds these files, so holding the first load back would cost that launch its recent pages.

**R1-3, fixed.** `tmLoadRetry` takes the telemetry at its start and ends itself with its injector, so no caller can
forget to stop it. After that nothing is reported, no attempt starts and no rejection escapes. Two tests end the app
with an attempt in flight, which then fails, or succeeds with a `use` that throws; a third ends it during a wait.

**R1-4, fixed.** The heading has 20 s, with the reason, and the test 150 s, since its two waits for the file may take
75 s. It is a longer wait, so there was nothing to see failing.

**R1-5, fixed.** `owner-path-cases.json` has a `chain` section: a note, its part and the part's gadget, with 14 cases
for a grant at each level or none, filtered and not. Both suites run it. The client builds its entities from the table,
and a server test holds the table's description to the server's model. That test caught two mistakes of mine in the
description. The two rules agree on every case. The client's own chain test is gone, as the table covers it. With the
server's walk cut off after one owner, "the owner of both alone, filtered" fails.

**R1-6, fixed, and it was the race.** With `warmUp(page, '/1')` the launcher test passed 6 of 6 (three in each
language), where it had failed 5 of 6. I did not measure the delay a first visit sees.

**The pinned bar test: neither the app nor what the test proves is wrong. My way of repeating it was.**
`--repeat-each` runs the copies in parallel workers, and every copy signs in as the same user, the tabs tester. I
recorded, for each sync, its tab, its trigger (from the app's own `tm.sync.completed`) and the hub events before it.

| Run | What each copy recorded in its window |
|---|---|
| 4 copies, one after another (`--workers=1`) | One `preferences` event, one sync, all 4 passed |
| 2 copies in parallel | Two `preferences` events, `3.4d68…` and `3.7789…`: its own change and the other copy's |

Every sync in the windows came from the leader's tab, and in the parallel run its trigger was `event`. The two parallel
changes landed 5 ms apart, so one sync covered both and the copies passed. Further apart, each is a sync of its own,
which is right, and the test counts it. I recorded no copy that failed, so that step is reasoned. It explains the 2 to 4 syncs, on the base commit too, and why CI, which runs
one copy, is green. The lead in the review, an event without a value that waits up to 10 s, plays no part: the events
carry their value.
The failure in the full run was another one: the test ran out of its 60 s and never reached the count. The test now has
120 s and says how to repeat it. What it proves is unchanged, and none of the recording code is left.

### The merge of the next integration (`c1ef516cf`)

No file conflicted. Ten files had changes from both sides, and I looked for conflicts of meaning:

- **`Snapshots/web.json` was stale on that branch.** Its change to an export request's documentation had not reached the
  snapshot, so `The_development_openapi_document_matches_its_snapshot` failed. I regenerated the file: two descriptions
  changed. If that branch regenerates it too, the lines are the same.
- **`detailsRoute` fell by 8 KB**, which I checked, since a measure that misses a file would look the same. The page's
  imports in both published builds show it is real: the dialog shell (6.4 KB) and the confirm (1.6 KB) now load on
  use, as that branch's "Discard changes in the dialogs' chunk" intends. Its limit now has 8 KB of slack.
- No bytes had to be recovered.

| Measure, KB gzip | Merged | Limit |
|---|---|---|
| Acme `initialJs` | 243.85 | warns at 244 |
| Acme first frame | 56.44 | 56.5 |
| Acme `searchRoute` | 121.84 | 122 |
| Acme `detailsRoute` | 86.10 | 94.5 |
| `@tellma/core` | 57.84 | 58 |
| `@tellma/core`, the cap at gzip 9 | 57.75 | 58 |
| `/leader` | 4.08 | 4.1 |
| `/realtime` | 15.81 | 16 |
| `/details` | 30.45 | 30.5 |
| `/attention` | 6.10 | 6.5 |
| Session flows chunk | 3.98 | 4 |
| Grid engine | 15.01 | 15.04 |

**Checks on the merged tree**

| Check | Result |
|---|---|
| `dotnet build Tellma.slnx` | Succeeded, 0 warnings |
| `dotnet format --verify-no-changes`, the two C# files both sides or this round changed | Clean |
| `Tellma.Core.Tests`: Access, Api, Caching, Client, Crud.Query, Excel, Identity, Localization, Metadata, Users | 3,385 passed, 2 skipped |
| Abstractions and Testing unit tests | 1,093 passed; 186 passed, 1 skipped |
| `Tellma.Distro.Acme.Web.Tests` | 80 of 81 passed; the last is the snapshot above, which passes since |
| Client `lint`, `typecheck`, `typecheck:emitted`, `build`, `size:check`, `api:check` | Passed |
| `lint:test` | 623 of 624 passed, beside the browser specs. One fixture build test ran past its 5 s; its file passed alone (15). The fixture build meets its budgets, `searchRoute` at 121 KB included; its figure was not noted. |
| `core` specs: app, entity, l10n, leader, realtime, attention, details, session, settings page, report studio | 1,298 of 1,300 passed, beside `api:check`. The two others passed alone (36 and 55): a row's flash that had already ended, and a wait of 4 s. |
| Acme client lint and unit tests | Clean; 42 passed, no new screenshots |
| Acme Release publish with its budgets | 0 errors, 0 warnings |
| `attention-assignments`, `multi-tab` and `realtime-recovery`, chromium and chromium-ar | 29 of 29 passed (`multi-tab` runs in English only, by the config) |

**Not run on the merged tree:** the integration suites; the full `core`, `core-ui` and `Tellma.Core.Tests` suites; the
identity server's tests; the other browser specs; firefox and webkit.
