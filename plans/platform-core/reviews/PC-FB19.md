# PC-FB19: Blob fetch retry, details-axe worker block, e2e host connection log, share-picker probe

## Implementer notes

PC-FB19 is a fix batch (D-517) of five items: PC-F223, PC-F231, PC-F233, PC-F234 and PC-F203.
None has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All of the work
is in one commit on `pc/PC-FB19`.

- PC-F231: hardened in the product. A blob fetch (`tm-image`'s bytes) now retries a transient
  failure under the same bounded rules as a read. Unit-tested. No `/image` bytes. The Firefox
  sighting's cause is still not shown (see below).
- PC-F233: details-axe uses the shared `blockServiceWorker()`.
- PC-F234: the e2e host's log now holds Kestrel's connection events, each line timed to the
  millisecond and tagged with its connection id. The evidence does not show a cause yet, so there
  is no fix beyond the log.
- PC-F203: a diagnostic probe in the quarantined share test. The quarantine stays.
- PC-F223: dropped from the batch (D-517). The 55 s "stall" is the test's own network hold. The
  failure under it is the PC-F141 chunk batch-abort, and its fix is the product or harness
  recovery parked on Ahmad's open D-477 question (2). The quarantines stay.

### What was built

**PC-F231: a blob fetch retries a transient failure** (product; `tellma-core/src/api`)

- Confirmed: blob fetches were never retried. `TmHttpApi.#fetchBlob` built its call with
  `retried: false`, and the blob cache (`core-ui/image/internal/blob-cache.ts`, `fetchShared`)
  has no retry of its own. So one network failure or one 503 during a busy moment left the
  picture's load-failure notice up until the page reloaded.
- This is hardening of the fetch path, not the sighting's root cause (fix1, R1-3). The edit-mode
  picture in the Firefox catch is served from `tm-images-v1` and revalidated in the background,
  and a failed revalidation is silent (`runRevalidation` swallows it). The editor's notice can
  come only from a cache miss followed by a failed fetch, which the retry now helps, or from a
  decode failure, which it does not touch. The sighting stays unexplained. PC-FB16's edit-mode
  assertion stays its nightly detector, and a recurrence should be read as unexplained, not as
  a regression of this change.
- The fix: `#fetchBlob` now sets `retried: true`. A blob GET is idempotent, so it uses the read
  rules `#run` already applies: two network retries (1 s, then 3 s, with jitter) only while
  `navigator.onLine`; two retries for a 429 or a 503 with `Retry-After`; one for
  `server-outdated`. Each retry emits `tm.api.retry`. Unchanged: an abort ends at once and is
  never retried (the blob cache tells an abort apart by the signal's reason), a watchdog timeout
  is never retried, the call stays out of the request log, and the retry resends the same
  `If-None-Match`.
- Where: `tm-http-api.ts` (the call and the file's header comment), `tm-api.ts` (the `fetchBlob`
  TSDoc no longer says "never retried").
- Tests (`tm-http-api.spec.ts`, 152/152): the old "honours the caller's signal and never
  retries" test is now two:
  - an abort is never retried;
  - a transient failure is retried as a read is: one network failure then the bytes (the same
    conditional GET is resent), a 503 with `Retry-After` then the bytes, three network failures
    rejected as offline after exactly three sends, and nothing in the request log.
- Bytes: the change lives in `@tellma/core` (58.16 of 58.2, unchanged). `@tellma/core-ui/image`
  is unchanged at 9.34 of 9.34, so no `/image` bytes were needed. Acme `corePrimaryFirstFrame`
  is 56.60 of 56.6, unchanged.

**PC-F233: details-axe on the shared worker block** (tests; `specs/details-axe.spec.ts`)

- The `with no service worker` describe's inline `test.use({ serviceWorkers: 'block' })` is now
  `blockServiceWorker()` from `support/acme.ts`, with a three-line reason beside it, as the
  README's rule asks.
- Run on chromium and chromium-ar at `--repeat-each 3 --retries 0`: all passed.

**PC-F234: Kestrel connection events in the e2e host's log** (tests; `host/acme-e2e-host.mjs`,
`README.md`)

- The CI catch (an `APIRequestContext` POST that got `socket hang up` and never reached the app)
  came about 20 s into the run with the host up about 57 s. That is far inside Kestrel's 130 s
  keep-alive timeout. Nothing in the old log could say whether the host saw the connection, so
  the cause cannot be found yet.
- The host now passes `CONNECTION_LOGGING` to the web host as Serilog settings through
  environment variables. These are e2e host settings only; the deployment's `appsettings.json` is
  unchanged.
  - Debug overrides, under the deployment's Warning for `Microsoft.AspNetCore`, for:
    - `Microsoft.AspNetCore.Server.Kestrel.Connections`: accepted, started, stopped,
      disconnecting, rejected, application aborted, keep-alive responses;
    - `Kestrel.BadRequests`: header timeouts, bad request data, abnormal ends;
    - `Kestrel.Http2`: connection and stream errors (frames are Trace, so they stay out);
    - `Kestrel.Transport.Sockets`: received FIN, sending FIN or RST, resets;
    - `Kestrel.Https`: failed or timed-out TLS handshakes.
  - I checked the category names against the strings in the 10.0.12 Kestrel assemblies.
  - The console template becomes
    `{Timestamp:HH:mm:ss.fff} [{Level:u3}] {Message:lj} {TraceId} {ConnectionId}{NewLine}{Exception}`.
    Each request line now carries its connection id from Kestrel's log scope, so a request can
    be lined up with its connection's events and a test's failure time.
- Verified locally: `host.log` shows `Connection id "…" accepted/started`, `established using …
  Tls13`, `completed keep alive response`, `received FIN`, `stopped`, and request lines ending
  in their connection id. The cost is small: in the details-axe and report-journeys run, the
  connection lines numbered in the hundreds against about 8,300 request lines. Browsers share
  HTTP/2 connections, and only the HTTP/1.1 `APIRequestContext` calls add a keep-alive line per
  request.
- The README's run section says what the log now holds.
- No cause is fixed. With the next catch, the log shows one of four things: a Kestrel-side close
  or reset on that connection, a refused request, a failed handshake, or no trace of the
  connection at all (a client-side stale keep-alive socket). Playwright's `HttpsHappyEyeballsAgent`
  keeps sockets alive process-wide, and `maxRetries` defaults to 0. If the log points at the
  client, the fix would be `maxRetries` on the suite's `callWeb`-style posts or a fresh agent. I
  did not build that without the evidence.

**PC-F203: a probe on the quarantined share test** (tests; `specs/report-journeys.spec.ts`)

- `recordPickerPresses(page)` runs once the share dialog's people section shows, before the
  picker's fill (fix1, R1-1: first placed between the fill and the click, where its round trip
  could change the race it watches). It adds window listeners:
  - Capture-phase `pointerdown` and `click` listeners record what the press landed on, before
    the page's handlers run: the option's id and text, its rendered `data-active` and
    `aria-disabled`, the rendered active option or options of the listbox, and whether the
    event's path is inside the listbox. Each line carries its frame (an animation-frame count
    since the probe started) and the event's `timeStamp` (fix1, R1-2): `data-active` follows
    aria's `active()` only after the next render, so a click in its pointerdown's frame read a
    render that may predate the press.
  - A bubble-phase `click` listener records that the click got through every handler, then the
    grant rows, the input's `aria-expanded` and the active option. It reads the grant rows again
    a frame later.
  - A one-line verdict mirrors the picker's own condition. `onListboxClick` commits only a click
    inside the listbox on an enabled option, and then commits the option that is active at that
    moment, so the verdict reads, for example, `handler commits; 1 frames after down; rendered
    active <id> of N, on <id> (true); through, grants 0 []; a frame on 1 [7]`.
- If the grant-row assertion fails, the test attaches the record (`picker-presses`) and rethrows
  with the record leading the message. The nightly quarantine summary's 300-character excerpt
  therefore shows the verdict first. The original assertion message follows.
- The verdict answers both questions in the brief:
  - Did the click reach `onListboxClick`? Inside the listbox, on an enabled option.
  - What did the grant list see? The rows after the handlers and a frame later.
  - It also separates the likely shapes: no option active at click time (aria's pointerdown did
    not activate the row), a different row active, the click stopped before the window (no
    "through"), or the pick emitted but no row rendered.
- `@quarantine` stays in the title. The test passed 6/6 locally (chromium and chromium-ar,
  repeat 3). A scratch copy of the probe (not committed) printed its record on chromium-ar. For
  a real click the verdict read `handler commits the active option ng-option-…-0 of 2, on
  ng-option-…-0 (active=true); through, grants 0 []; a frame on 1 [1001]`. So the grant row lands
  a frame after the click handlers, which the probe's second read covers. A synthetic click with
  no pointerdown read the same, because the first row is already highlighted.

**PC-F223: dropped (D-517), with the mechanism read from the three CI catches**

- I read the page watches of the three catches: CI 49724255269 (My settings, chromium-ar),
  49868043569 (reports page, chromium) and 49901369067 (reports page tabs, chromium-ar).
  - The "~55 s stall" is not a stalled worker. It is the test's own `holdNetwork` hold.
    `warmReportPage` and `launchWarm` hold every server request, then wait for headers that never
    come. Every pending request in the reports (bff/user, distribution-info, the summaries,
    client/sync, hub negotiate, telemetry) shows "waited ~53-55 s" from the hold, and the test
    times out at 60 s.
  - The real failure comes earlier. On a worker-answered document, 0.1-0.4 s after commit,
    several page requests routed through the worker fail together with `net::ERR_ABORTED`. These
    are chunks; in 49868043569, `chunk-Y2Y7YMC0` and `chunk-WDYWDZTQ` at 5.250 s, 0.25 s after
    the 5.001 s commit (fix1, R1-5: that run's summaries and telemetry failing at 3.980 s were the
    departing document's requests, 26 ms before the next commit, not part of the batch abort; no
    catch shows an API read batch-aborted). The devtools lines say "no answer had begun,
    0 bytes received" and "still the page's document". There was no navigation, the worker was
    steady (one start, no version change), and `/ngsw/state` read NORMAL. Bypassed reads and
    worker-originated fetches were not aborted.
- This is the PC-F141 shape: lazy chunks batch-aborted with no navigation, Linux only (PC-F141's
  probe 47402219758 recorded the same shape, and 760 Windows navigations were clean).
  - PC-F141's review (a53bf134) places the cancel in Chromium's subresource loading, not in the
    worker's config or registration.
  - Chromium keeps a failed module failed for the document, so the only recoveries are a reload
    in the product, a warm-up or launch retry in the harness, or both. That is Ahmad's open
    D-477 question (2), which D-481 parked PC-F141 on.
  - Building either recovery here would answer that question unasked, and a harness retry alone
    was ruled to hide the product exposure.
  - Locally the failure does not reproduce: 0/200 in PC-FB16, 1/100 in PC-F222, all on Windows.
- One hypothesis is untested: all three catches ran under `holdNetwork`'s `context.route`.
  Playwright then enables `Fetch` interception and `Network.setCacheDisabled(true)` on the page
  and worker sessions. Settling it needs a Linux CI A/B (the same tests with and without the
  route), which is a probe dispatch for the orchestrator to approve.
- The quarantines on warm-launch :418/:419, the reports-page list/shift and :503 stay, and so
  does the Flaky row.

### Deviations

- PC-F231 departs from spec 0024 §10.5 ("`TM_BLOB_FETCHER` is a fetch GET with If-None-Match
  ... It is never retried"). That is the only rule it departs from (fix1, R1-4: the first commit
  also cited a spec 0010 §10.5 table, which does not exist). The inline comment in `#fetchBlob`
  cites 0024 §10.5. Proposed amendment to spec 0024 §10.5 for Ahmad:
  - the `TM_BLOB_FETCHER` paragraph: "It is retried on a transient failure as a read is (this
    section's table); an abort and a watchdog timeout are never retried.";
  - a row in §10.5's first table: "blob fetches (`tm-image`, an email's inline images) | the
    caller's | destroy, `src`/`etag` change, leaving the viewport | yes".
- PC-F223 dropped (D-517): its fix waits on D-477 (2). See above.

### Open risks

- PC-F231: a picture whose server is down now shows its load-failure notice about 4 s later,
  after two network retries, instead of at once. A busy `tm-image` grid offline is unaffected
  because the retry needs `navigator.onLine`. The blob cache coalesces waiters per URL, so a
  retried fetch is still one request per URL at a time.
- PC-F234: the log grows by about five lines per connection and one per HTTP/1.1 response.
  Nothing parses `host.log`.
- PC-F203: the probe's listeners stay on the window for the rest of the test. They only push
  strings, and only this test installs them.

### What reviewers should examine hardest

1. Whether `retried: true` on blob fetches is the right bounded retry, or whether the blob cache
   should own a narrower one. The cache would need bytes in `/image`, which is at its ceiling.
2. The PC-F223 drop. Read the reasoning against the three page watches. If the reviewer thinks
   the e2e host or the worker config is the cause, they should say what evidence would show it.
3. The probe's verdict logic against `tm-entity-picker`'s `onListboxClick` and `domActiveKey`.

### Tests run

- Client: `pnpm run lint` OK; `typecheck` OK; `typecheck:emitted` OK; `tokens:check` OK;
  `build` OK; `size:check` OK (`@tellma/core` 58.16 of 58.2, `/image` 9.34 of 9.34, `/details`
  29.25 of 29.25, `/entity` 14.65 of 15, `/entity-editing` 12.99 of 13, `/leader` 4.10 of 4.1,
  `/search` 31.45 of 31.5); `api:check` OK (no report changed); `docs:build` OK.
- `ng test core --include tm-http-api.spec.ts`: 152/152.
- Acme unit tests (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client test`): 41/41.
- Acme Release build: within budgets (initialJs 245.35 of warn 245.5, corePrimaryFirstFrame
  56.60 of 56.6, detailsRoute 92.22 of 93, searchRoute 120.50 of 121).
- Acme e2e (`TELLMA_E2E_SQL=container`, `--repeat-each 3 --retries 0`, chromium and
  chromium-ar): details-axe and report-journeys, 87 passed, 3 skipped (the no-sales-card test runs
  in Arabic only, unchanged), including the quarantined share test 6/6. The host's log
  showed the new connection lines.
- E2E package: `lint` (prettier check) OK for the changed files; `typecheck` OK.
- No .NET changes, so no `dotnet build` or `dotnet format`.

## Review 1

Read: the diff of ea1f3fca, the LEDGER rows (PC-F203, F223, F231, F233, F234, F141) and Flaky
rows, D-517, D-477, D-481, spec 0024 §10.3-§10.5, 0010 §D.6/§D.9, 0016 §2.2, 0005 §7.1-§7.2, 0032
§10 (the email body's inline images), PLAN.md §6-§7, `tm-http-api.ts` (`#fetchBlob`, `#run`,
`#attempt`, `#unanswered`, `#refusal`), `blob-cache.ts`, `tm-image.ts` (`load`, `swapIn`),
`tm-entity-picker.ts` (`onListboxClick`, `domActiveKey`), the e2e host and `support/acme.ts`, and
the failed-job log of CI 49868043569 (`gh run view --log-failed`). Nothing was built or run
(D-424); pc/PC-FB19's only CI run (49926697699) is the skipped non-integration push.

Per item, beyond the findings:

- **PC-F231.** A blob GET is safe to retry. It is idempotent, carries no body, and the retry
  resends the same `If-None-Match`. `#run` re-runs the user check before each retry (an expiry
  or a changed user ends the call; a 401 is never retried). An abort ends the wait at once and
  `fetchBlob` still rethrows `signal.reason`. A watchdog timeout returns `retry: null`. The blob
  cache's per-URL coalescing keeps one request per URL during the waits. No spec sets a deadline
  on `tm-image`'s failure state (0005 §7.2 "Failure & quota", 0010 §D.9, 0031 §6.3, 0032), so the
  longer wait breaks no rule. It is about 4 s on network failures, and up to 2 × 30 s on a
  `503 Retry-After` or 30 s on a `server-outdated` verdict. The tests pin a network retry with the
  same conditional GET, a 503 retry, the bound (seven sends in all), no log entries, and an abort
  with no retry. A blob watchdog timeout is pinned only through the shared read test
  ('ends a black-holed read without retrying it'), which takes the same `#unanswered` path.
  That is enough.
- **PC-F234.** Test-only. Only `acme-e2e-host.mjs` and the e2e README change, and the
  deployment's `appsettings*.json` are untouched. The settings index `WriteTo[0]`, which is the
  Console sink in `appsettings.json`. Serilog's `AddSerilog` factory bypasses MEL's filters, so
  the Debug overrides take effect, as the local log shows. The added categories log connection
  ids, protocols, FIN/RST/reset and handshake failures, and no headers, cookies or tokens. Volume
  is about five lines per connection and one per HTTP/1.1 response. The PR tier sets
  `failOnFlakyTests`, so a sighting that passes on retry still fails the step and uploads
  `.artifacts` with `host.log`.
- **PC-F233.** Sound. `blockServiceWorker()` calls `test.use({ serviceWorkers: 'block' })` on the
  same extended `test` the spec imports, inside the same `describe`, so nothing about the scan
  changes. CI 49868043569 already ran that describe green with the inline form.
- **PC-F223 drop.** Proven from the evidence I could read. In 49868043569 every pending request
  ("waited 50.8-55.1 s") was sent after `holdNetwork` began, and the test timed out in
  `anyHeadersShownAt` under the hold. The cause sits underneath: `chunk-Y2Y7YMC0` and
  `chunk-WDYWDZTQ` fail together with ERR_ABORTED at 5.250 s, 0.25 s after the 5.001 s commit,
  with no later navigation. Then come "Failed to fetch dynamically imported module", a
  `ChunkLoadError`, and `/ngsw/state` NORMAL. That is D-479's widened PC-F141 shape, parked on
  D-477 (2), so D-517's drop applies. One detail of the write-up is wrong (R1-5).
- **PC-F203.** The probe only observes: passive window listeners and no `preventDefault` or
  `stopPropagation`. The try/catch rethrows, so the quarantined test's outcome is unchanged. The
  excerpt fits the summary script's 300 characters, since `firstError` flattens whitespace. Two
  points weaken it as a detector (R1-1, R1-2).

### Findings

**R1-1 (minor) PC-F203: the probe adds a round trip between the fill and the click, inside the
race it is meant to catch.** `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/report-journeys.spec.ts:555-558`.
`recordPickerPresses(page)` is a `page.evaluate` placed after `picker.fill('sales')` and before
the option's `click()`. The suspected defect is a click that commits nothing, which depends on
what aria holds as active when the click arrives, and that is set by the search's answer and
auto-highlight landing after the fill. The extra CDP round trip gives that answer more time to
land before Playwright starts the click's actionability checks. On the starved runner that
shows the failure, this can lower the catch rate of a test that already fails rarely (one CI
sighting). *Fix:* install the probe before the fill, right after
`expect(dialog.locator('[data-tm-people]')).toBeVisible()`. Its listeners react only to
`pointerdown` and `click`, the fill dispatches neither, and the verdict is rewritten by each
later click, so installing it earlier changes nothing else.

**R1-2 (minor) PC-F203: the verdict reads the rendered `data-active`, not aria's active state
that the handler commits.** `report-journeys.spec.ts:152-156` against
`client/projects/core/tellma-core-ui/entity-picker/tm-entity-picker.ts:2351-2353, 2385-2391`.
`onListboxClick` commits `domActiveKey()`, which reads aria's `active()` signal. The probe
instead reads `[attr.data-active]`, a host binding that updates only at the next change
detection (zoneless: a timer or rAF task). Chromium runs input tasks ahead of timers and
frames. On a starved runner, a pointerdown and its click can both run before that change
detection. The verdict then says `the active option none of N` or names the previous row,
while the handler commits the right one, or it hides the reverse. That is the very case the
probe must tell apart ("no option active at click time" in the implementer notes). *Fix:* make
the probe show whether the DOM was fresh. For example, keep a rAF tick counter started with
the probe and put the tick count and `event.timeStamp` on both the `down` and the `click`
lines. A click in the same tick as its pointerdown then reads as "render not yet updated",
not "nothing active". Label the field as the rendered active option.

**R1-3 (minor) PC-F231: the fix is sound hardening, but the evidence does not show it explains
the Firefox sighting, and the notes say it does.** `plans/platform-core/reviews/PC-FB19.md:24-28`.
PC-FB16's own diagnostic (its R1-2 response) found the edit-mode picture is served from
`tm-images-v1` and revalidated in the background with `If-None-Match` (304). On that path a
failed fetch is silent: `runRevalidation` swallows every error
(`client/projects/core/tellma-core-ui/image/internal/blob-cache.ts:422-423`). The editor's
notice can come only from a cache miss followed by a failed fetch, which the retry now helps,
or from a decode failure (`client/projects/core/tellma-core-ui/image/tm-image.ts:574-579`),
which it does not touch. So "That fits the Firefox catch" overstates the case, and closing
PC-F231 as the sighting's cause would skip D-011's root cause. *Fix:* keep the code change.
Reword the note as hardening of the fetch path, with the sighting's cause still not shown.
Keep PC-FB16's edit-mode assertion as its nightly detector, and leave a watch row so a
recurrence is read as unexplained, not as a regression of this fix.

**R1-4 (minor) PC-F231: the deviation cites a spec section that does not exist.** Commit
message ("spec 0010 10.5's table"); `plans/platform-core/reviews/PC-FB19.md:157`. Spec 0010 has no
§10.5, and its only blob-fetch text (§D.6) says nothing about retries. Spec 0016 §2.2's retry
contract covers the POST surface only. The one rule the change departs from is 0024 §10.5
(lines 1962-1963). The deviation goes to Ahmad as an amendment, so a phantom target sends him
looking for text that is not there. *Fix:* cite 0024 §10.5 alone. The proposed wording is sound;
also put blob fetches in §10.5's first table ("blob fetches (`tm-image`, an email's inline
images) | the caller's | destroy, `src`/`etag` change, leaving the viewport | yes"), so the
table and the `TM_BLOB_FETCHER` paragraph agree.

**R1-5 (minor) PC-F223: one piece of the evidence is misread: the summaries in 49868043569 were
not batch-aborted.** `plans/platform-core/reviews/PC-FB19.md:131-134`. In that run's page
watch, `inbox/summary`, `assignments/summary` and a telemetry POST fail at 3.980 s. That is
26 ms before the commit at 4.006 s of the navigation sent at 3.925 s, and one of them had
already been answered 200. These are the departing document's requests, the shape
`page-watch.spec.ts` pins as "a departing document's held request as failed while still the
page's, before the next commit". The batch abort in that run is the two chunks at 5.250 s.
This matters because the write-up feeds Ahmad's D-477 (2) choice: a batch abort that also hit
API reads would widen PC-F141's exposure beyond module loads, which the evidence does not show.
*Fix:* drop "and in 49868043569 the summaries too", or replace it with the two chunk ids and
their timing. The drop's conclusion stands.

### Responses

- **R1-1 (fixed).** `recordPickerPresses(page)` now runs right after the people section shows,
  before `picker.fill('sales')`, so nothing runs between the fill and the option's click. Its
  listeners react only to `pointerdown` and `click`, and the fill dispatches neither.
- **R1-2 (fixed).** The probe counts animation frames from its start. The `down` and `click` lines
  carry `frame N at <event.timeStamp> ms`, and the verdict says how many frames separate the
  click from its pointerdown. Every active field is labelled as rendered (`rendered active`,
  `rendered-active=`), and the TSDoc says `data-active` follows aria's `active()` only after the
  next render. On an uncommitted copy (chromium-ar, three runs), Playwright's click put the
  pointerdown and the click in the same frame every time:
  `handler commits; 0 frames after down; rendered active ng-option-…-0 of 2, on ng-option-…-0
  (true); through, grants 0 []; a frame on 1 [1001]`. The row was already rendered active by
  the search's auto-highlight, so "0 frames" is the normal case. A failing run can therefore
  tell "rendered state predates the press" apart from "nothing active".
- **R1-3 (fixed in the notes).** The code stays. The notes now call PC-F231 hardening of the fetch
  path, with the Firefox sighting still unexplained: the edit-mode picture comes from the cache
  with a silent background revalidation, and a decode failure is untouched. PC-FB16's edit-mode
  assertion stays its nightly detector. I cannot edit LEDGER.md: the orchestrator should keep a
  watch row so a recurrence reads as unexplained, not as a regression of this change.
- **R1-4 (fixed).** The deviation now cites spec 0024 §10.5 alone, and says the first commit's
  "spec 0010 §10.5's table" does not exist. The proposed amendment adds the blob-fetch row to
  §10.5's first table as well as the paragraph's new wording. The fix1 commit message carries the
  correction; the earlier commit is not amended.
- **R1-5 (fixed).** The PC-F223 evidence now names that run's batch abort as `chunk-Y2Y7YMC0` and
  `chunk-WDYWDZTQ` at 5.250 s, 0.25 s after the 5.001 s commit. It says the summaries and
  telemetry failing at 3.980 s were the departing document's requests, and that no catch shows
  an API read batch-aborted. The drop's conclusion is unchanged.

Fix1 checks: E2E package `lint` (prettier check; the only warnings are the uncommitted zz-*
scratch specs) and `typecheck` OK; report-journeys on chromium-ar, `--repeat-each 3 --retries
0`, 27/27 passed, including the quarantined share test 3/3.
