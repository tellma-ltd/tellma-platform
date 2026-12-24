# PC-FB65: The bell's four missing flows, and a preference sent once as the page closes

## Implementer notes

PC-FB65 is a batch of two items: **PC-F391** (#54) and **PC-F392** (#152). Base b18442108. No item was dropped. No `docs/` file
changed. ARCHITECTURE.md's folder tree gained the new test tool.

### PC-F391: the bell's four missing flows

**What was wrong.** Four flows of `specs/attention-jobs.spec.ts` were `test.fixme` placeholders. Two act on a job that still
runs, and a sample job ends within moments. Two read one notice's read state, and shared an inbox with other flows.

**How a job is held.** A new console tool, `distributions/acme/test/Tellma.Distro.Acme.TableLock`, holds an exclusive lock on one
table of a tenant's database until its input ends. A job that writes that table next stands still there, running as the server
and the client see it. Nothing in the product changed. Readers go on, since a tenant's database reads the last committed rows.
The tool says when the lock is held and when a request first waits on it, so no flow sleeps. `support/table-lock.ts` runs it with
the settings the host already writes for the Migrator's `set-state`, and the lock ends with the process, however the flow ends.

- An export waits at `core.Blobs`, its workbook written and its progress at 99%.
- An import waits at `acme.Customers`, in its first chunk of 10,000 rows.

**The inbox.** Two tenants, 14 "Acme Jobs" and 15 "Acme Jobs (Arabic)", with `jobs@localhost` and `jobs-ar@localhost` as their
only individuals, made as the imports tests' tenants are. A lock also holds other writers of the table, so these flows needed a
tenant of their own, not a principal alone. A fixture empties the inbox first, and at the end releases the locks and ends the
flow's jobs.

**The flows**, in English and Arabic:

- An export shows 99% live, is stopped from the bell, leaves it and is stored as `Cancelled`. The lock is released only after
  that, and no notice says the export is ready.
- An import's Stop asks first, in an import's words. Its Import page then says it stopped and lists what it saved. The last row of
  the first chunk is stored and the row after it is not.
- A bell row opened with Ctrl+click opens its export in a new tab. The first tab stays where it is and shows the row read.
- Mark as read, then Clear, act on two of three notices. The third is untouched by each.

**Tests.** The four flows, in both projects, ran ten times in a row with two workers against one host: 120 of 120 passed, the
file's two older flows included. Afterwards no lock tool ran, no transaction was open, and both tenants held no job of a flow
that had not ended. `SampleDataTests` has a fact for each new tenant.

**Shared code.** The start of an import larger than a chunk, and the read of a stored credit limit, moved from
`import-confirmation.spec.ts` to `support/transfer.ts`. The control plane's reading moved from `tenant-state.ts` to
`support/control-plane.ts`. `startBackgroundExport` takes a tenant and a search.

**Two findings in the product, not changed.** Neither breaks a flow, and each needs a decision:

1. **A user's own long save can block all their later requests in that tenant (issue 154).** Every save holds a shared lock on
   its user's `core.UserStamps` row until it commits. Two writers of that row wait for it: a preference write, and the stamp of
   the user's last activity, which an ordinary request makes once a minute. Each later request of the user then queues behind
   the waiting one, so no preference write is needed: any user whose own save runs across the minute's stamp meets it. Seen on
   SQL Server with an import's chunk held: the bell's Stop took 29 s to answer behind a preference write, and 15 to 25 s when
   it carried the stamp itself. Without a held lock the wait is as long as the save, for an import as long as a chunk of up to
   10,000 rows takes to save. The import's flow therefore holds its page's preference writes back, and the suite's host makes
   the stamp once per user.
2. **Stop takes up to two minutes on a running export or import.** The worker reads the request at its next lease renewal, a
   fifth of a ten-minute lease (spec 0020 §5.2). The bell says "Stopping…" until then, and an export that ends first succeeds.

### PC-F392: a preference sent once as the page closes

**What was wrong.** A closing page fires `pagehide` and then `visibilitychange`, hidden. `TmPreferences` sent its unsaved keys at
the first by a request that outlives the page, and then again at the second as an ordinary write.

**The fix.** After a `pagehide` that sent every key, the hidden flush does nothing until the page is visible again or has a
`pageshow`. After one whose 16 KB limit left keys out, it runs as before, their last chance. No answer to the `pagehide` send is
read, so the keys stay unsaved with their timers. A page that lives on therefore still knows them and saves them when they are
due. A page that is only hidden flushes as before.

**Why the timers were left alone.** Holding every flush after `pagehide` was tried first. A page fires no timer between its
`pagehide` and its end, so it adds nothing there, and it would stop all saving on a page that gets a `pagehide` and lives on.

**Tests.** `tm-preferences.spec.ts`, under `pagehide`:

- A waiting key is sent once as the page closes.
- The keys no answer confirmed are saved once the page comes back, and the page flushes again when it next hides.
- The unsaved keys are sent again at each close of a page that came back. This one passes without the fix and is kept as a guard.
- A page that lived on after a `pagehide`, visible with no `pageshow`, flushes when it next hides.
- The keys the 16 KB limit left out are flushed as the closed page goes hidden.

With each rule undone, its test fails: the hidden flush let through (the first two), a `pageshow` listener that does nothing (the
second), `left` not cleared by a visible page (the fourth), `left` set whatever the limit left out (the fifth). The page that is only hidden is held by the older "flushes the write-behind keys at once when the page hides".

**In a real browser** (Chromium, on the e2e host, counting the preference requests the server logged after a view change):

| Page | Before | After |
|---|---|---|
| goes to another page of the origin | 2 | 1 |
| its tab is closed | 2 | 1 |
| goes to `about:blank` | not counted | 1 |
| stays open | not counted | 1 |

**Not seen in a real browser:** a return from the back/forward cache. Playwright's Chromium reports the cache as disabled for it
(`BackForwardCacheDisabledForDelegate`), so the page loaded anew. That case rests on the unit test, which plays the events by hand.

**Bytes.** They came back from the same class: `set` builds the key's new facts once, the `pagehide` list spreads them, and the
reading of a refusal's paths is shorter. After the review, the drop of a frozen tenant's keys joined the last branch of the same
reading. Their older tests pass unchanged.

## Deviations and open choices

1. **How the job is held (PC-F391).** The brief offered a gate in the host's composition or a lock in the database. The lock was
   chosen, since the host stays the shipping program. It is held by a small .NET console project, because the browser suite's
   Node code has no SQL client that reaches every server the host can use. New names: the project `Tellma.Distro.Acme.TableLock`,
   tenants 14 and 15, `jobs@localhost`, `jobs-ar@localhost`.
2. **A tenant, not only a principal (PC-F391).** Said above: a table lock reaches every writer of the tenant.
3. **Another job's progress makes the import's Stop be read at once.** A renewal carries every lease of the tenant, so the flow
   starts a one-row export after Stop. Otherwise the flow would wait up to two minutes, longer than the 30 s after which the held
   save gives up.
4. **The new tab is polled.** Playwright sees no end to the document request of a tab that the service worker answers before
   Playwright follows it, and its waits on that tab's elements hang. The page itself is complete, so the flow polls `isVisible()`.
5. **A return saves the keys when they are due, not in the same moment (PC-F392).** The page's timers go on where they stopped.
6. **Over 16 KB, some keys are still sent twice (PC-F392).** The hidden flush that gives the left-out keys their chance is the
   ordinary one, so it also writes the write-behind keys that the `pagehide` had sent. Leaving those out would cost bytes that
   `@tellma/core` does not have, and the second write stores the same value.

## Spec sentences to change

- **0025 §9.4, the table, "Write-behind":** "at once on `visibilitychange: hidden`" becomes "at once on `visibilitychange: hidden`,
  unless a `pagehide` that sent every key came first".
- **0025 §9.4, "On `pagehide`", at the end:** "When every key fitted, the hidden flush that follows in the same unload sends
  nothing, so a closing page sends each waiting key once; when the cap dropped some, it runs, and they have a second chance. The
  keys stay dirty, since no answer is read: a page that lives on saves them when they are due, and flushes as it hides again once
  it was visible or had its `pageshow`."
- **0025's test table, "Preferences":** after "the `pagehide` bodies per tenant and their shared cap", add "one send per waiting
  key as the page closes, and a flush of what the cap dropped; the unconfirmed keys saved by a page that lives on".

## Sizes

In KB gzip, on local builds. No limit was raised.

| Chunk | Before | After | Limit |
|---|---|---|---|
| `@tellma/core` | 57.81 | 57.79 | 58 |
| `@tellma/core`, gzip 9 | 57.70 | 57.68 | 58 |
| Acme `corePrimaryFirstFrame` | 56.36 | 56.35 | 56.5 |
| Acme `initialJs` | 243.76 | 243.76 | warns at 244 |

The fixes of review 1 left every one of these as it was.

## Checks

Those of the first push; review 1's are under its responses. All on the pushed code, but for the ten runs in a row, which ran on the same flows before the preference fix was in the host's client.

- **.NET:** the solution built with 0 warnings; format is clean on the four changed files; `SampleDataTests` 25 of 25 on a
  SQL Server container; `Tellma.Distro.Acme.Web.Tests` 81 of 81.
- **Client:** lint, `lint:test` (636), typecheck, `typecheck:emitted`, `@tellma/core`'s unit tests (5,543), Acme's (55), build,
  `size:check`, `api:check`, and the Acme Release build within its budgets.
- **Browser suite's package:** typecheck, lint and test.
- **Browser**, two workers, English and Arabic, a fresh container and the suite's own host: `attention-jobs`,
  `import-confirmation`, `page-watch`, `view-toggle` and `multi-tab` (English only by its project): 52 of 52.
  `search-transfer`, whose helpers moved, passed in both languages on the host started by hand.

In that run by hand, five tests failed for reasons of the setup, not of the code. The four new flows in English met a stored Tiles
view that the preference check had left with `jobs@localhost`, and a `multi-tab` test met a host without tenant 9. All five
pass in the run above.

**Not run:** the rest of the browser suite, the nightly and performance flows, Firefox and WebKit, the .NET suites no change
touches, LocalDB, and Linux, which CI covers.

## What to examine hardest

- `TableLock` and `support/table-lock.ts`: that a lock always ends, also when a flow times out or its worker dies.
- The import flow's 30 s from the held save to its release. Its last wait takes only what is left of the first 25 s, so a
  machine too slow for them fails there by name.
- `tm-preferences.ts`: `left`, set by a `pagehide` that sent every key and cleared when the page is visible or has its `pageshow`.
- `support/transfer.ts` and `host/acme-e2e-host.mjs`, which PC-FB63 may touch too.

## Review 1

### Findings

Reviewed by reading `b18442108..783c386f3`; nothing was built or run (D-424), and the branch has no CI run yet. No blocking
finding, 1 major, 6 minor. Paths under `distributions/acme/test/Tellma.Distro.Acme.E2E/` are given from that folder.

**R1-1 (major). The import flow holds back preference writes, but not the user's activity stamp, which blocks in the same way.**
`specs/attention-jobs.spec.ts:362-366`.

- The held chunk's save keeps a shared lock on the user's `core.UserStamps` row until it ends
  (`src/core/Tellma.Core/Data/Batches/PersistChecks.cs:174`, `REPEATABLEREAD`).
- The connect prologue of an ordinary web request writes `LastActiveAt` to that row when the last stamp is 60 s old
  (`src/core/Tellma.Core/Access/ConnectPrologue.cs:250-252`; `UserConnector.StampAllowed`). `callWeb` and Stop are both such
  requests.
- Failure: a stamp falls due while the chunk is held. The request that carries it (Stop, `customers/export/start` or
  `jobs/query`) waits for the save, and the user's next ones queue behind it. The save gives up after 30 s and rolls back.
  The import then stops with nothing saved, so `data-tm-import-committed` and the chunk's last credit limit both fail.
- When it hits: the flow's first request, or the end of the flow before it, sets the last stamp. On a fast machine the save is
  held well inside the next 60 s, which fits ten clean runs in a row. On a slow runner, or after a different wait in the export
  flow, the 60 s end inside the held window. CI fails on a flake even when the retry passes (`failOnFlakyTests`).
- Not run. To confirm it, set the user's `LastActiveAt` two minutes back and restart the host, or drop its connect cache, just
  before Stop.
- Fix: give the e2e host a long `Tellma__Access__ActivityStampInterval` (60 s is its minimum, it has no maximum, and no flow
  reads the stamp). The cached time of the last stamp then keeps the flow's requests from writing it. Name the stamp in the
  flow's comment.
- The first of the "Two findings in the product" is understated for the same reason. It needs no preference write: any user
  whose own save runs across the minute's stamp has the request that carries it, and those after it, wait for the save. The
  issue to be filed should say so.

**R1-2 (minor). The import flow has 30 s from the held save to the release, and one of its own waits may take 20 s of it.**
`specs/attention-jobs.spec.ts:366-395`.

- Inside the 30 s of `Tellma:Data:CommandTimeout` it opens the bell, waits for the lock, stops the job through the question,
  starts an export and polls it for up to 20 s. A slow runner can pass every wait and still release too late. The failure then
  reads as "nothing saved", not as a timeout. The implementer's notes name this risk but leave it.
- Fix: raise `Tellma__Data__CommandTimeout` on the e2e host, for example to two minutes. The comment on `STOP_MS` then needs
  its second route (the write that gives up after 30 s) reworded; the renewal still ends the export within `STOP_MS`.

**R1-3 (minor). A key the 16 KB cap drops at `pagehide` has lost its second chance.**
`client/projects/core/tellma-core/src/state/prefs/tm-preferences.ts:212-219`, `:699-701`.

- Before, the hidden flush that followed sent every write-behind key that was due, the ones the cap had dropped included. The
  notes' own table shows that such a write often reached the server (2 requests logged as a page closes). Now nothing sends them
  again, and a page that closes loses them.
- It takes more than 16 KB of unsaved keys, so it is rare, and the spec allows the drop. But the double send is the only thing
  this item had to remove.
- Fix: let `#pagehide()` return whether it sent everything, and set `left` from that. If the bytes do not allow it, record the
  loss as a deviation. No test covers a cap drop followed by hidden.

**R1-4 (minor). After a `pagehide`, only `pageshow` turns the hidden flush back on, so a page that lives on without one keeps it
off for good.** `tm-preferences.ts:210-223`.

- The timers still save, but a tab switch no longer flushes at once. A mobile browser that then ends the hidden tab without a new
  `pagehide` loses up to 10 s of changes, which were saved before.
- I know of no current browser that does this on a normal path. The suite does: `sentTelemetry` (`support/reports.ts:806`),
  `leaderAcquired` (`support/tabs.ts:595`) and the page watch dispatch a `pagehide` on a page that stays open.
- Fix: clear `left` when `visibilitychange` reports the page visible too. Keep `pageshow` for a page restored while hidden. Add a
  unit test: `pagehide`, visible with no `pageshow`, a new key, hidden, one write.

**R1-5 (minor). The export flow does not prove that its progress is live.** `specs/attention-jobs.spec.ts:319-327`.

- A one-row export reaches 99% within moments of its start, before the flow clicks the bell. Opening the panel reads the inbox's
  summary (`TmAttention.#opened`), so that read can bring the 99%. The comment "The page never reloads, so the progress came to it
  live" does not follow. With `job.changed` lost, the progress assertions still pass, and the row's later exit can come from the
  leader's poll.
- Fix: open the bell first, then start the export with `callWeb` (`customers/export/start`), as the import flow does for its
  second job. Expect the row to appear and reach 99% within a time shorter than the poll. Or reword the comment and claim less.

**R1-6 (minor). The two notice flows keep the default 60 s, below what their own waits and their fixture allow.**
`specs/attention-jobs.spec.ts:411`, `:441`, `:191-199`.

- "Mark as read and Clear" signs in, warms the app and then runs three exports one after another, each with a 30 s poll. On
  LocalDB in the nightly a slow job or two passes the test's limit while every single wait is still within its own.
- The fixture's end may wait `STOP_MS` (150 s) for a job left running, which a 60 s test cuts short. The next flow then starts
  with that job, and its notice, in the shared inbox.
- Whether 60 s is short in practice needs a Windows run. Fix: `test.slow()` or a set timeout on both, and the fixture's own
  timeout for its end.

**R1-7 (minor). A watcher that fails is not reported while the flow waits on it.**
`distributions/acme/test/Tellma.Distro.Acme.TableLock/Program.cs:73-78`.

- `Main` looks at the watch task only after its input ends. If the watcher cannot connect or its query fails, `awaited` is never
  written, the process lives on, and `lock.awaited()` hangs until the test's 240 s limit. The SQL error shows only when the
  fixture releases the lock. That release then throws (`support/table-lock.ts:106`), so the fixture skips ending the flow's jobs
  (`specs/attention-jobs.spec.ts:192`).
- Fix: catch the failure in `WatchAsync`, write it to standard error and end the process with a non-zero code, which rejects
  `awaited()` at once. In the fixture, end the jobs in a `finally` after the releases. `Console.In.ReadToEndAsync` blocks its
  caller, so racing it with the watch needs a `Task.Run`.

**The proposed sentences for spec 0025 §9.4.** Right but for one clause, "so a closing page sends each key once" (also in
`client/projects/core/tellma-core/README.md`, "Preferences"). A key whose ordinary write is in flight as the page closes is sent
again by `pagehide`, as the same section says. Write "so a closing page sends each waiting key once". The sentences also need
to follow whatever R1-3 and R1-4 change.

**Checked, with nothing to report.**

- `tm-preferences.ts`: a frozen tenant, two tenants, a key changed between the two events (no `pagehide` listener of the client
  sets a preference), and an answer that comes after `pagehide`. The three byte savings behave as before: `sending` and `kind`
  are kept; an index past the end, a repeated key and a path that names no key give the same result; only a path that is an array
  could now read differently, and the server sends none.
- Stop acts on a running job in both flows, since each waits for the lock first. The import saves its first chunk and nothing
  after it. The Ctrl+click and the selection flows each fail if their action does nothing or acts on another notice.
- The lock ends with its process: a closed pipe, a killed worker, or a release. The query on `sys.dm_exec_requests` runs as `sa`
  in the container and as the instance's owner on LocalDB.
- The host builds the tool in the run's own configuration, so `ci.yml` and `nightly-tier.yml` need no step. It is not packable,
  and no published project references it.
- The two tenants and principals are in every place that lists the imports tests' ones. The helpers moved to `support/` behave as
  before.

### Responses

All seven are fixed, R1-2 by its second route. `@tellma/core` stays at 57.79 KB.

**R1-1, fixed.** The fault is real. With the import started so that the stamp's minute ran out while the chunk was held, Stop took
15, 18 and 25 s to answer, each time until the save gave up. In one of these runs the import then started over, stopped with
nothing saved, and the flow failed as described; in the others the save was sent again and still went through. (That failing run
shared its tenant with a second copy of the flow, since `--repeat-each` runs copies side by side.) The host now sets
`Tellma__Access__ActivityStampInterval` to 365 days. No flow reads the stamp. With it, and the stamp 13
minutes old, Stop took under 40 ms in both languages and the flow passed. The flow's comment and the README name the
stamp, and the first product finding above says that the stamp alone is enough (issue 154). No product code changed for it.

**R1-2, fixed in the flow; the host keeps 30 s.** Two minutes were tried and break the export flow, which relies on the 30 s. A
renewal does not end a save already sent (`DataExecutor` gives a sent persist no cancellation), so a stopped export leaves only
when its save gives up and the worker claims the job again, up to 30 s later. With two minutes that took 136 s in Arabic and
150 s in English, where the flow ran past `STOP_MS` and failed. So the command timeout stays, and with it the comment on `STOP_MS`. The import
flow's one long wait, 20 s, is now what is left of the first 25 s since the lock was seen to hold the save. A machine too slow for
that fails there, with "the stop is read while the save still waits", and not later as "nothing saved".

**R1-3, fixed.** `#pagehide()` returns whether every key fitted, and `left` is set from that. When the limit left keys out, the
hidden flush runs as it did before. It also sends the write-behind keys that did fit a second time (deviation 6). Test: "gives the
keys the 16 KB cut left out a last flush as the closed page goes hidden".

**R1-4, fixed.** `left` is cleared when `visibilitychange` finds the page visible, and still by `pageshow`. Test: "flushes when it
next hides on a page that lived on after a pagehide, visible with no pageshow". The older test of a page that comes back now has
its `pageshow` alone, with the page still hidden, so it goes on proving that listener.

**R1-5, fixed.** The flow opens the bell on an empty inbox, with the hub connected and the bell's own read answered, then starts
the export past the page and gives it 30 s to show 99%. The inbox polls only while it lists a running job, a minute after its last
read. Proved by dropping the hub's `job.changed` events: the bell then says there is nothing, and the flow fails at that wait.

**R1-6, fixed.** Both notice flows are `test.slow()`. The `jobs` fixture has a time of its own, `STOP_MS` and 90 s, so neither its
sign-in nor its end counts against a flow.

**R1-7, fixed.** The tool waits for its input and its watch side by side. A failed watch is written to standard error and ends the
tool with 1. Proved by ending the watcher's session: the tool ended 0.2 s later, with its input still open. (With the driver's
default reconnection the watch survives that and goes on.) The fixture ends the flow's jobs in a `finally` after the releases.

**The sentences for spec 0025 and the README** say "each waiting key once", and follow R1-3 and R1-4.

**Checks.** The solution builds with 0 warnings and the lock tool's file is format-clean. Client lint, `lint:test` (636),
typecheck, build, `size:check`, `api:check`, `@tellma/core`'s unit tests (5,545) and the Acme Release build within its budgets all pass,
as do the browser package's typecheck, lint and test. `attention-jobs` passed five times in a row, 60 of 60, in both languages with two
workers on one host started by hand. The final run, on a fresh container and the suite's own host and client, was
`attention-jobs`, `import-confirmation` and `view-toggle` in both languages: 20 of 20.

**Not run:** the rest of the browser suite, the nightly and performance flows, Firefox and WebKit, the .NET suites, LocalDB, and
Linux.

## Fix 2: the new tab Playwright never announced (CI 51589876042)

**What was red.** "a bell row opened in a new tab is marked read", `chromium-ar` on Linux, attempt 1. `waitForEvent('page')` waited
the test's whole 180 s.

**The tab ran.** Its own telemetry is in the page watch, sent 30 s after the click: a warm launch of `/:t/notifications/:id/open` in
772 ms, then `/:t/exports/:id` with `inbox/read`, `exports/get` and the page's load all `ok`. So the product did its part, and only
the event was missing. It is not the Chromium fault of issue 44, in which scripts the worker answers fail to load: here every
request succeeded.

**The cause.** Playwright (1.61.1, `FrameSession._initialize`) announces a tab once every call of its setup is answered and the tab's
first navigation is known: the document its frame tree shows, or a `Page.frameNavigated` event after that. It waits for that event
with no limit. Both the app and the identity server send `Cross-Origin-Opener-Policy: same-origin`, for which Chromium gives the
new tab's document a new process. When that document commits just as Playwright attaches, Chromium sends everything but
`Page.frameNavigated`: the frame tree still shows the empty page, then come the new document's execution contexts, its load and its
paints. So the event stays away for good.

**Seen in 40 lines without the app** (a page, a link, Ctrl+click), on Windows with the browser held to four cores or fewer, with every
DevTools message recorded. In each lost tab every call was answered, and `Page.frameNavigated` alone was missing.

| The new tab's document | Opened | Never announced |
|---|---|---|
| from the service worker, with the header | 191 | 3 |
| from the network, with the header | 195 | 2 |
| from the service worker, without the header | 418 | 0 |
| from a Playwright route on another site, without the header | 350 | 0 |

With all 20 cores to use it was lost four times in under 500 tabs while a host was starting beside it, and not once in 2,656 on a
quiet machine. So blocking the worker would not have been a fix.

**On the real app**, on four cores: each project opened 94 tabs from the bell's row, one after another. All 188 were read. One in English was not
announced 0.3 s after it showed the export, but only later, as it was closed at the latest.

**The fix.** `openedBy` (`support/new-tab.ts`) does the click, takes the one tab the browser then has more in the page's context, and
reads its address and its elements through the browser's own DevTools session. In the small case above it read 891 tabs of 891, five
of which Playwright never announced. The bell's flow proves what it did: the row opens in a new tab that lands on the export and
shows its download, and the first tab stays and shows the row read.

**The other flows that wait for `page`.** "Account opens the identity server's page in a new tab" (`my-settings.spec.ts`) has the same
cause and takes the same fix. The rest do not: the email frame's link opens a routed page without the header
(`outgoing-emails.spec.ts`), the client suite's menu stories are served without it (`menu-rich.spec.ts`), and `launchRealTabs` opens
blank pages.

**Checks.** On four cores, two workers, `--retries 0`: the bell's flow passed 40 of 40 in English and 40 of 40 in Arabic, and so did
the account flow. Each project ran in one worker of its own, since two copies of the bell's flow would share a tenant.
`attention-jobs` and `my-settings` whole, both languages, two workers: 28 of 28. The browser package's typecheck and lint pass.

**Not run:** Linux, which CI covers; the rest of the browser suite. No product code changed.
