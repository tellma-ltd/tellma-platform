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

## Review 1

Read only (D-424): the diff, the tests and the specs. Nothing was built or run, so two points
below say where only a run settles them.

What holds, checked by reading:

- **PC-F173.** The worker's manifest names `/index.html` as its index, and the build output holds
  no other HTML file. The worker caches that response and replays its headers, so stamping the
  development endpoint's `index.html` closes the gap. A publish's manifest already stamped every
  route and encoding of the shell (`StampAsset`, `SpaHostingTests`). Both new tests fail without
  the fix: the .NET one on `Cache-Control`, the e2e one on the header comparison.
- **The two `outgoing-emails` steps are CSP effects, not regressions.** The `data:` font is refused
  by the app's `font-src 'self'`, which PC-215's deviation 16 already measured. The frame's remote
  navigation is refused by the app's `frame-src 'self' blob:`. See R1-1 for how the second is
  pinned.
- **PC-F186's drop is clean.** No `ngsw-bypass` or `TM_WORKER_BYPASS_HEADER` anywhere, and
  `run-supersede.spec.ts:88` keeps its `test.fail`.
- **PC-F175, PC-F185, PC-F179.** The handler no longer returns `false`. The unit test types with a
  real keyboard and fails without the fix. Every report and studio event now sends its kind in
  lower case, and both studio events are asserted exactly.

### Findings

**R1-1 (major): the `_self`-link test pins the spec's own rule as a gap, and nothing now asserts
what a user gets.**

- Where: `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/outgoing-emails.spec.ts:163-206`
  (the title, the `test.fail` at 185-188) and the header comment at 34-38.
- The pin points the wrong way.
  - Spec 0032 §10.2 says "Nothing remote ever loads". PC-215's deviation 12 records the remote
    page loading on a `_self` click as a limitation, not as wanted behaviour.
  - Under the app's policy the frame's navigation is refused, so the limitation is gone. A
    published app always had the policy, so this is what every user has always got.
  - The test's title and comments say the link "should load the remote page" and call the
    refusal "a known gap".
- The pin never clears. None of D-496's options (A, B or C) changes `frame-src`, so PC-F172's
  ruling leaves this test failing for good.
- Failure scenario: every assertion after the click sits under the pin. If the viewer stops
  showing the email again after a refused navigation (the frame left on the browser's error
  page), or Back stops leaving the page, the test still fails "as expected" and CI stays green.
  This is the production path, and no test holds it.
- Suggested fix:
  - Turn it into a passing test of the behaviour under the policy. After the click: no remote
    request (`remote()` stays `[]`; measure it), the frame's `src` is `shown` again, the greeting
    shows, and Back behaves as measured.
  - The suite's watch records the one `frame-src` violation. Run the flow in a context without
    the watch, as `service-worker.spec.ts` does, and assert that single violation there.
  - Rename the test, correct the header comment, and reword PC-F200: what is left for Ahmad is
    whether a `_self` link that does nothing is acceptable. PC-215's deviation 12 needs the same
    correction.
- The `data:` font pin is right as it stands: the frame's own policy admits the font (§10.2), and
  D-496's option A would clear it.

**R1-2 (minor): the development endpoint picks the shell by the request path's text, not by what
it serves.**

- Where: `src/core/Tellma.Core.AspNetCore/Surfaces/SpaHosting.cs:313-326`.
- Failure scenario, on a Windows development host: `GET /%5Cindex.html`.
  - Kestrel decodes the path to `/\index.html`, and `{**path:file}` matches it.
  - `IsIndexAsset` compares `\index.html` with `index.html` and says no, so no header is set.
  - The physical file provider trims leading separators, `\` included on Windows, and serves
    `index.html` as `text/html`.
  - A navigation there runs the shell with no policy. The 8.3 short name (`/INDEX~1.HTM`) is a
    second spelling where the volume keeps short names.
- Not run: this comes from reading how Kestrel and `PhysicalFileProvider` treat the path. Only a
  request against a Windows host settles it. It needs a development host and a separate
  injection to matter, hence minor.
- The same check also leaves any other HTML file under the web root without a policy. Acme's
  build has none today.
- Suggested fix: decide in `OnStarting` from the response instead of the path. When the response's
  `Content-Type` is `text/html`, apply the shell's headers. Add a row to
  `SpaHostingBuildManifestTests` for a second HTML file, and one for `/%5Cindex.html` that expects
  either a 404 or the headers.
- While there: the guard at line 308 may never be true. For a source that is not the group's own
  route source, group conventions run on a fresh builder before the endpoint's metadata is
  copied in (my reading of `EndpointDataSource.GetGroupedEndpoints`, not verified). If so, every
  manifest asset is wrapped too. That is harmless, since the headers are the same, but the
  comment at 306 would be wrong. A debugger or a one-line assertion settles it.

**R1-3 (minor): the integrate CI run is the first time most of the e2e suite runs under the
policy. No code change is asked for.**

- Where: the effect of `SpaHosting.cs:302-327` on every flow that calls `warmUp`;
  `support/acme.ts:379-386` is the watch.
- Before this commit, every page loaded after `warmUp` was answered by the worker with no policy.
  The suite's watch could hear nothing there, and Trusted Types were not enforced. Now both
  apply.
- The implementer ran five spec files, as PLAN §7.1 item 4 allows, and that is how the two
  `outgoing-emails` steps were found. About 120 other files have not run under the policy.
- Only the integrate run settles it, and the nightly run for Firefox and WebKit, where
  worker-answered pages now carry the policy as well.
- For the orchestrator: a red e2e test on integrate is more likely a real violation the missing
  policy hid than a flake. Each one needs a fix or a fix row, not a quarantine.

**R1-4 (minor): the composition rule has no test.**

- Where: `client/projects/core/tellma-core/reports/src/tm-report-parameter-control.ts:352-357`;
  `tm-report-parameter-field.spec.ts:177-205`.
- "Enter that ends an IME composition commits nothing" is a new rule. Deleting
  `!event.isComposing && event.keyCode !== 229` passes every test.
- Suggested fix: in the keyboard test, dispatch a `keydown` Enter with `isComposing: true`, and
  one with `keyCode` 229, and expect no commit. A plain Enter then commits once.

### Responses

R1-1: fixed in fix1 (PC-F200 closed). The pinned test is now a passing test of what happens under the policy. Its name is "refuses the remote page a link aims at the frame itself, then shows the email again in place".
- It runs in a context of its own, with its own `tmCspWatch`.
- Measured in Chromium, after the click:
  - the frame shows `chrome-error://chromewebdata/`, then the email's `blob:` again;
  - the greeting shows again;
  - no remote request is made (`remote()` stays `[]`);
  - `history.length` grows by one, for the click;
  - exactly one violation is recorded: `frame-src` blocking `https://remote.invalid`, on the email page.
- Back shows the document again twice, as it did before, and leaves the page on the next Back. Nothing remote is requested.
- The product needed no change. The header comment is corrected.
- The `data:` font pin under PC-F172 is unchanged.
- PC-215's deviation 12 still describes a remote page loading, which only happened without the policy. It is in an integrated review file, so I left it for the orchestrator.

R1-2: fixed in fix1. `StampDevelopmentFiles` now sets the shell's headers in `OnStarting` on every `text/html` response, whatever the path's spelling.
- The guard was dead. A one-off trace showed that the group convention runs before any asset's metadata is added: none of the 22 endpoints it saw carried a `StaticAssetDescriptor`. So the guard is removed, and the comment now says that every endpoint of the group is wrapped. On a manifest asset the headers equal what `StampAsset` sets.
- New tests in `SpaHostingBuildManifestTests`:
  - a second HTML file (`help.html`) carries the headers;
  - a theory over `/%5Cindex.html`, `/./index.html`, `/x/../index.html` and `/INDEX.HTML` expects either a non-200 answer or the headers.
- I put the old path check back temporarily. Then `/%5Cindex.html` and `help.html` both failed: the Windows host does serve the shell at `/%5Cindex.html` with no policy, as the review predicted. Both pass with the fix.

R1-3: run with no code change needed. The whole chromium project ran once on a single worker with `TELLMA_E2E_SQL=container` and `--grep-invert "@nightly|@perf"`. 431 tests: 396 passed, 32 skipped, 3 failed. The suite's watch reported no CSP violation in any test.
- `centers` "opens as a tree…" and `studio-overlay` "a label edit re-renders…": timing failures on a cold start. Their chunks or deferred checks had not loaded within the 5 s expectation. Each failed once and passed once in a 2-repeat rerun. At base 64754bcc (product files checked out from base) each also failed 1 of 2. These are pre-existing flakes, not CSP.
- `admin-keyboard` "gives a new user's membership a one-hour window…": the cell read "Scheduled · …19:52–20:52" where "Active until" was expected. It passed 2 of 2 on rerun.
  - This looks like a minute-boundary race in the product: `tmWindowWrites` floors the start to the commit minute, so the cell's state must have been read at an earlier `now`.
  - It has nothing to do with the CSP and is out of scope; reported to the orchestrator.

R1-4: fixed in fix1. `tm-report-parameter-field.spec.ts` has a new test, "commits nothing on an Enter that ends an input method composition, in a number and a text field".
- For a number field and a text field, it dispatches a keydown Enter with `isComposing: true`, then one whose `keyCode` is 229, and expects no commit. A real Enter then commits once.
- Mutation-checked: removing both checks, `!event.isComposing` alone, or `event.keyCode !== 229` alone each fails this test.

fix1 checks:
- .NET:
  - AspNetCore tests with the PR filter: 1143 passed; the SpaHosting subset is 58.
  - `dotnet format` clean.
- Client:
  - `lint` and `typecheck` pass.
  - `ng test core` passed on `tm-report-parameter-field` and `tm-report-studio` (55 tests).
  - `build` and `size:check` pass: `@tellma/core` at 57.95 / 58.
  - Acme Release build within budgets: initialJs 244.58 / 245, corePrimaryFirstFrame 56.40 / 56.5, detailsRoute 92.40 / 92.5.
- e2e package: `lint` and `typecheck` pass.
- e2e on chromium and chromium-ar, `--repeat-each 3`: `outgoing-emails` and `service-worker`, 30 passed.

## Integration

Merged origin/platform-core (07fa23f5) with no conflicts. Two files both sides touched, `report-journeys.spec.ts` and the AspNetCore README, merged cleanly.

One fix the merge exposed:
- The batch's typed keyboard tests in `tm-report-parameter-field.spec.ts` left focus and keyboard state on the shared browser page.
- When the merged `tm-report-studio.spec.ts` ran after them in the same browser, its first create-mode test timed out waiting for the definition.
- Each file passes on its own (studio: 45 passed twice), and the pair passes with the base version of the parameter spec.
- The parameter spec's `afterEach` now calls `userEvent.cleanup()` and blurs the active element. With that, the pair passes (55 passed, twice).

Integration checks:
- .NET:
  - `Tellma.slnx` build succeeded with 0 warnings.
  - AspNetCore tests with the PR filter: 1145 passed.
  - `dotnet format` clean on the touched files.
- Client:
  - `tokens:build-css`, `lint`, `typecheck`, `typecheck:emitted` and `api:check` pass.
  - `build` and `size:check` pass: `@tellma/core` at 57.97 / 58.
  - Acme Release build within budgets: initialJs 244.61 / 245, corePrimaryFirstFrame 56.42 / 56.5, detailsRoute 92.47 / 92.5.
- e2e package: `lint` and `typecheck` pass.

### CI fixes: the region-change test quarantined

CI run 48903151268 on 583439b8 failed `my-settings.spec.ts` "a region change re-formats a date the app already shows" on chromium.
- **Attempt 1:** after the region pick and Back, the date text never changed.
- **Retry:** no locale write came back. Attempt 1 had ended before its reset, so the auditor was still on the region the retry picked, and picking it again sends no write.

The cause is a date dependence in the test. This batch does not cause it.
- **How the test picks:** it takes the first region option whose sample (`1234.5` and today's numeric date) differs from the default's (United Kingdom).
- **On most days:** that option is American Samoa. Its month-first date and 12-hour clock re-format the scheduled date.
- **When the day and month numbers match in the auditor's zone (GMT+0):** a month-first numeric date reads the same as the default's. 12 Dec 2026 is such a day; the CI run was at 00:21 UTC that day. Anguilla and Antigua read the same that day too. The pick then lands on Austria, which differs only in its number separators.
- **Why it then fails:** Austria formats the medium date and short time exactly as the United Kingdom does, so the text cannot change.
- **The evidence:**
  - `Intl` gives identical samples for en-GB and en-AS on 12 Dec, and different ones on 11 Dec.
  - en-AT and en-GB give the same medium date and time.
  - The retry's page watch shows the auditor already on en-AT.
  - platform-core's own run 48877157660 passed this test at 21:27 UTC on 11 Dec.
  - Locally on chromium with `--repeat-each 3`, it fails 3 of 3 at this batch's HEAD. It also fails 3 of 3 with `SpaHosting.cs` reverted to platform-core's, rebuilt by the host's `dotnet run`.
- **No CSP violation:** the run shows none on the path. The suite's watch fails a test on any violation, and the region page, the locale write and Back all completed.

What was done:
- The test is tagged `@quarantine`, with an inline note on the cause.
- Its fix is to pick a region whose date and time format differs from the default's, not only its sample.

CI-fix checks:
- e2e package: `lint` and `typecheck` pass.
- `my-settings.spec.ts` on chromium with the PR filter (`--grep-invert "@nightly|@perf|@quarantine"`) and `--repeat-each 3`:
  - On one worker, 15 passed.
  - On six workers, 14 passed. The profile Save failed once with a 409, because two copies of the same test were saving the steward's row at once. CI never runs two copies of a test.

### Re-merge after PC-B09

PC-B09 landed on platform-core at c7370d7e with its own fix for the same region test. In English, the test now picks the United States, which formats dates differently on every day.
- The merge took PC-B09's fix and dropped this batch's `@quarantine` tag and note. `my-settings.spec.ts` now matches platform-core's.
- Arabic still takes the first region whose sample differs.
  - That path is not date-dependent. The Arabic list offers only the Arabic language's regions. `Intl` writes each of them day-first, in the same layout, so they differ only in digits and separators, and the pick is the same on every day.

Re-merge checks:
- .NET:
  - `Tellma.slnx` built with 0 warnings.
  - AspNetCore tests with the PR filter: 1145 passed.
  - `dotnet format` clean on the touched files.
- Client:
  - `tokens:build-css`, `lint`, `typecheck`, `typecheck:emitted` and `api:check` pass.
  - `ng test core` passed on the batch's specs and PC-B09's import and export specs (94 tests).
  - `build` and `size:check` pass: `@tellma/core` at 57.97 / 58.
  - Acme Release build within budgets: initialJs 244.61 / 245, corePrimaryFirstFrame 56.41 / 56.5, detailsRoute 92.46 / 92.5.
- e2e package: `lint` and `typecheck` pass.
- e2e, `my-settings.spec.ts` on chromium and chromium-ar with the PR filter and `--repeat-each 3`, one worker: 36 passed.
  - That includes the region test 3 times in each project.
  - The run was on 12 Dec UTC, a day whose day and month numbers match.
