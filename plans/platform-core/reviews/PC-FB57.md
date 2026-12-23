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
so the two cannot drift. A chain of owners is tested on the client only: the server's walk over one did not change,
and I found no server test of it.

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
  so two never overlap. Each failure is reported.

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
- **An entry point whose shared file is lost** goes on trying, every 5 minutes at the most, and reports each failure.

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
  the cause of the extra syncs. It is not this batch's, since the base has them, but the test needs an owner.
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
3. The client's `reachable` against the server's rule on a chain of owners, which the shared table does not cover.
4. The nine icon names removed.

## Review 1

### Findings

### Responses
