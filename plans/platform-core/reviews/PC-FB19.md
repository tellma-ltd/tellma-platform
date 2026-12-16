# PC-FB19: Blob fetch retry, details-axe worker block, e2e host connection log, share-picker probe

## Implementer notes

PC-FB19 is a fix batch (D-517) of five items: PC-F223, PC-F231, PC-F233, PC-F234 and PC-F203.
None has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. All of the work
is in one commit on `pc/PC-FB19`.

- PC-F231: fixed in the product. A blob fetch (`tm-image`'s bytes) now retries a transient
  failure under the same bounded rules as a read. Unit-tested. No `/image` bytes.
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
  picture's load-failure notice up until the page reloaded. That fits the Firefox catch: the
  stored picture failed once in the details editor right after the save.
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

- `recordPickerPresses(page)` runs just before the people picker's option is clicked. It adds
  window listeners:
  - Capture-phase `pointerdown` and `click` listeners record what the press landed on, before
    the page's handlers run: the option's id and text, its `data-active` and `aria-disabled`,
    the active option or options of the listbox, and whether the event's path is inside the
    listbox.
  - A bubble-phase `click` listener records that the click got through every handler, then the
    grant rows, the input's `aria-expanded` and the active option. It reads the grant rows again
    a frame later.
  - A one-line verdict mirrors the picker's own condition. `onListboxClick` commits only a click
    inside the listbox on an enabled option, and then commits the option that is active at that
    moment, so the verdict reads, for example, `handler commits the active option <id> of N, on
    <id> (active=true); through, grants 0 []; a frame on 1 [7]`.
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
    are chunks, and in 49868043569 the summaries too. The devtools lines say "no answer had begun,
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
  ... It is never retried") and from the matching line in spec 0010 §10.5's table. The inline
  comment in `#fetchBlob` cites it. Proposed spec 0024 §10.5 wording for Ahmad: "It is retried
  on a transient failure as a read is (§10.5's table); an abort and a watchdog timeout are never
  retried."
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
