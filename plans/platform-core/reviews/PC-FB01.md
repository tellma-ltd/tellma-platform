# PC-FB01: Fix batch 1 (PC-F173, PC-F186, PC-F175, PC-F185, PC-F179)

## Implementer notes

### What was built, and where

- **PC-F173: the shell the service worker caches carries the server's CSP.**
  - Root cause: in a host that serves an unpublished build (the e2e host, any `dotnet run` with a
    Build static-assets manifest), ASP.NET Core's development runtime handler maps a
    `{**path:file}` fallback that serves files from disk. `SpaHosting` stamped that endpoint's
    metadata but not its headers, so `/index.html` fetched as a file came with no CSP, no
    `X-Content-Type-Options` and no `no-cache`. Angular's worker fetches `/index.html` as a file
    for its cache and answers every later navigation from that cached response, headers
    included, so a worker-answered page ran with no policy. A published app's `index.html` is
    an asset of the manifest and was already stamped by `StampAsset`; production was not
    affected, which matches the reading that the gap showed in Playwright only.
  - Fix (`src/core/Tellma.Core.AspNetCore/Surfaces/SpaHosting.cs`, `StampDevelopmentFiles`,
    ~88 and ~302): the group convention now also wraps the development endpoint's request
    delegate. For the shell's path it sets the shell's headers (`ApplyIndexHeaders`) on
    response start; other files keep the handler's own headers. Endpoints that carry a
    `StaticAssetDescriptor` are left alone.
  - Tests:
    - .NET: `test/core/Tellma.Core.AspNetCore.Tests/Surfaces/SpaHostingBuildManifestTests.cs`
      (new) boots a host with a Build manifest and no endpoints, as `dotnet run` does. "The
      shell fetched as a file carries the security headers" failed before the fix
      (Cache-Control null). Two more tests cover a navigation, and another file, which carries
      no policy. `IndexText` and `AssertIndex` in `SpaHostingTests.cs` became `internal` so they
      could be shared.
    - e2e: `specs/service-worker.spec.ts` (new). A navigation the worker answers
      (`fromServiceWorker()` true) carries the policy the server sends for the same navigation.
      The page then really runs under it: an image from another host is refused under
      `img-src`, and the `securitypolicyviolation` event names that policy. The probe is a load,
      not `new Function`, because CDP's `Runtime.evaluate` (behind `page.evaluate`) compiles
      text whatever the page's policy; a first draft that probed eval failed for that reason.
      The test uses its own context without the suite's CSP watch, since it causes a violation
      on purpose.
  - Side effects in `outgoing-emails`. Two of its Chromium steps passed only because the
    worker-answered page had no policy:
    1. The email's `data:` font. Under the policy it is refused in Chromium too, as PC-F172
       already records ("`font-src 'self'` blocks email `data:` fonts in every engine").
    2. A link the email aims at the frame itself. The app's `frame-src 'self' blob:` refuses
       the remote page: the frame shows Chromium's error page, the viewer then shows the
       document again, and the suite's CSP watch records the `frame-src` violation. This is
       new to the ledger, but it has the same root as PC-F172 (the app's policy governs the
       email frame), and the options of D-496 decide it too.
    Each step now lives in a test of its own, pinned with `test.fail` until PC-F172 is ruled
    on. The rest of the main test (the policy meta, the Arabic line, the `cid:` image, nothing
    remote, no script, the link with no target) still runs and passes.
- **PC-F186: dropped, blocked on the `@tellma/core` primary's ceiling.** Nothing of it is in
  this commit; `run-supersede` keeps its `test.fail`.
  - Finding: Angular's `ngsw-worker.js` (22.0.5) relays a page's fetch with a fresh request of
    its own. Chromium never aborts a FetchEvent's `request.signal` when the page aborts its
    fetch; a scratch probe measured this. So the worker cannot pass the abort on, and patching
    the stock worker would not help.
  - Fix that was built and checked: every call of the HTTP layer, and the `online` probe, sends
    Angular's `ngsw-bypass` request header. The worker then leaves the request to the browser,
    so the request on the network is the page's own, and the page's abort cancels it. The
    worker caches no API response, so nothing is lost. Side benefits:
    1. A call that finds no network fails as a network failure instead of getting the worker's
       synthetic `504`.
    2. The `online` probe no longer reads that `504` as an answer while the network is down.
    3. A keepalive `send` no longer depends on the worker.
    With it, the unit tests passed, and `run-supersede` without its `test.fail` asserted that
    the worker relayed no run and that each superseded run failed on the network.
  - Why it was dropped: `size:check` measured `@tellma/core`'s primary entry point at 58.02 KB
    with the change, against its 58 KB ratchet, and at 57.95 KB once it was reverted. Leaving
    out the probe's header, or sending an empty header value, saves only a few bytes. The brief
    says to stop rather than break a budget, and raising a ratchet needs Ahmad's ruling.
  - To land it: raise the `@tellma/core` primary ceiling to about 58.1 KB (or free about 30
    bytes elsewhere in the primary), then apply the diff the orchestrator holds. It covers
    `tm-api-wire.ts` (`TM_WORKER_BYPASS_HEADER`), `tm-http-api.ts` `#headers`, the
    `tm-api-online.ts` probe, their specs, `run-supersede`, and comment updates in the e2e
    helpers and specs that said the worker sends the API calls.
- **PC-F175 and PC-F185: number and text parameters take the keyboard.**
  - Cause: the inputs' binding `(keydown)="$event.key === 'Enter' && field.flush()"` evaluated
    to `false` for every other key, and Angular calls `preventDefault` when a handler returns
    `false`. So typing, Backspace, the arrows and Tab were all cancelled.
  - Fix (`client/projects/core/tellma-core/reports/src/tm-report-parameter-control.ts`, ~100,
    ~131, ~352): a `commitOnEnter` method that returns nothing. Enter still commits, except
    while an IME composes (`isComposing`, or `keyCode` 229).
  - Unit test (`tm-report-parameter-field.spec.ts`): a test with real keyboard input
    (`userEvent` from `vitest/browser`) for a number, a text, a Guid and an untyped parameter.
    Each case types, edits with Backspace, commits once on Enter, then Tabs to the next stop
    with no further commit.
  - e2e (`report-keyboard`):
    - The three pins are gone.
    - "Tab moves on" now also asserts that focus lands on a stop after the field, not on the
      body.
    - The text and Guid test asserts the run's arguments.
    - The pivot drill runs on the seeded pivot with its Year again, so Tab passes Year on its
      way into the grid.
- **PC-F179: `tm.studio.preview` sends `kind` in lower case.**
  - `tm-studio-checks.ts`: the preview timing now sends `kind` in lower case.
  - `tm-studio-state.ts`: `tm.studio.kind-switched` sends `from` and `to` in lower case too;
    see deviation 1.
  - Tests: `tm-report-studio.spec.ts` asserts both events exactly. In `report-journeys`, the pin
    is gone and the switch is asserted exactly.
- **Docs**: ARCHITECTURE.md (the PWA bullet: every route that serves the shell sets its
  security headers), the `tellma-core` README (studio telemetry), and the
  `Tellma.Core.AspNetCore` README (the development endpoint).

### Checks run

- .NET:
  - `Tellma.Core.AspNetCore.Tests` built, and run with the PR filter: 1138 passed.
  - `dotnet format --verify-no-changes` on the touched files: clean.
  - `Tellma.slnx` built with 0 warnings.
- Client:
  - `tokens:build-css`, `lint`, `typecheck`, `typecheck:emitted` and `api:check` (no API
    change) all pass.
  - `ng test core` on the four touched spec files passed (211 tests); the F186 specs were then
    reverted to their base.
  - `build` and then `size:check`: `@tellma/core` at 57.95 / 58 KB.
  - Acme Release build: initialJs 244.68 / 245, corePrimaryFirstFrame 56.46 / 56.5,
    detailsRoute 92.43 / 92.5, measured with F186 still in; reverting it can only lower them.
  - Acme unit tests: 41 passed.
- e2e package: `lint` and `typecheck` pass.
- e2e on chromium and chromium-ar, `--repeat-each 3`, `TELLMA_E2E_SQL=container`:
  - `report-keyboard`, `report-journeys` and `run-supersede` (still pinned) all passed.
  - `service-worker` and `outgoing-emails`: 30 passed, after the two fixes below.
  - The first run failed two tests. The service-worker probe used `new Function`, which
    `page.evaluate` compiles whatever the policy. The `outgoing-emails` link step aimed at the
    frame was refused, as described above.
- I did not run `typing-aborts`, `paging-aborts` or `discover-abort`: they cover the abort path,
  and PC-F186 left it unchanged.

### Deviations

1. **`tm.studio.kind-switched` is lower-cased too.** The finding names only `tm.studio.preview`.
   But `report-journeys` lower-cased the switch's kinds "as the preview's", and every other
   report event spells kinds in lower case, so the two studio events now agree with the rest.
   The spec's telemetry table lists `from` and `to` without a case.
2. **PC-F173 is fixed on the server, not in the worker.** The ledger suggested that the worker
   keep or re-apply the policy. The worker already keeps the headers it was served with; the
   development endpoint served the shell without them. So the fix is to the endpoint, and the
   worker is unchanged. A published deployment was never affected.
3. **`outgoing-emails` has two new `test.fail` pins.** The `data:` font step and the step for a
   link aimed at the frame are each a test of its own, pinned with PC-F172's gap. Both used to
   pass only because of PC-F173.

### Open risks

- The CSP e2e test checks Chromium (both projects). It reads the policy the server sends rather
  than a copy, so a policy change will not break it.

### What reviewers should examine hardest

- `SpaHosting.StampDevelopmentFiles`:
  - Does it run for every development endpoint the handler maps?
  - Is `IsIndexAsset(file, file)` the right test for the shell path (including `/` and a
    trailing-slash path)?
  - Does `OnStarting` with `ApplyIndexHeaders` override every header the static file
    middleware sets?
- `commitOnEnter` and IME composition (`keyCode` 229).
