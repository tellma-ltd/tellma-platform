# PC-FB70: PC-F400, less code at the start, so launches get faster

## Implementer notes

PC-FB70 is one item, **PC-F400** (#58, #20). The diff starts at 195afa100. No `docs/` file changed.
These notes were rewritten after review 1. The first commit's second change, and its launch timings, are withdrawn (below).

### In short

1. **About 7 KB of Angular's HTTP code is out of the main bundle.** The module was there whole, and never ran. A lint rule keeps it so.
2. **No launch time was shown to get better.** The bytes are certain; at Slow 4G they are worth roughly 30 ms, too little to measure here.

### For the public issues

- **#58 (cold):** "The main bundle is 5.7 KB smaller compressed (184.7 to 179.0 KB). No measured change in launch time." Nothing more holds on a real host.
- **#20 (warm):** nothing to report.

### What was wrong, and what it does now

The default of `TM_BLOB_FETCHER` loaded `import('@angular/common/http')`, so that apps with a fetcher of
their own would not carry it. It did the opposite. `@angular/platform-browser` already imports that module, and the bundler
keeps *every* export of a module that is both in the main bundle and the target of an `import()`. The default now imports a small
module of ours (`blob-fetcher/internal/tm-http-blob-fetcher.ts`), which imports by name the three things it uses. The rest is dropped.
Those three stay in main, roughly 4 KB gzip: the bundler splits by file, and `platform-browser` holds the file there. Only a default
that does not use `HttpClient` would free them, which changes what spec 0005 promises; I left it.

- *What waits for it:* the first fetch of an app that uses the default fetcher. The platform's apps never do.
- *If its chunk is lost:* as before. The fetch rejects, `tm-image` shows its placeholder, and development logs why.
- *Guard:* a lint rule, `tm/no-angular-import-call`, refuses `import('@angular/…')` in shipped browser code. A search of the
  build's graph found one other `import()` of a module main holds: the Arabic package's list of re-exports, 1.6 KB of source.
  That is language code, PC-FB69's area; nothing worth moving.

**Also kept: `tmUrlPath`.** Five primary files each had their own copy of "a URL without its query and fragment", and the URL
serializer a longer form of it. They share it now, with the same result for every input. On its own it wins next to nothing: the
first frame is 56.47 KB, and was 56.48. I kept it for that, for carrying no risk, and because it ends five copies.

### Withdrawn: the launch page not counting as the first page

The first commit made the startup's later work (the worker's registration, the recents, the leader, the idle loads) wait past the
launch page at `/`. It is taken out whole, with its tests, because it brings no gain on a real host. The figures that spoke for it were wrong twice:

- **The host.** On `localhost` Angular's worker downloads the whole app at once; elsewhere it waits for idle (R1-1).
- **The starting build.** I had published it with an old compiled copy of the build tools, whose `index.html` preloads the Arabic and the two
  mono fonts in every language: 188 kB; a current build preloads the Latin face alone. **Every cold figure of the first commit carried that fault**, so all are withdrawn.
  A first repeat for this review had it too (12 pairs with the CPU slowed, 12 without: about 1.8 s "faster"), and is not evidence either.

**The measurement that decided.** One host and one publish; between launches only the main bundle's file was swapped, for a copy of the same
compressed size that differs in one character: the rule on, or off. One shaped link (1.6 Mbps, 150 ms round trip) for the page and its worker, CPU not
slowed, alternating order.

*The scope:* the worker tests its scope with `(^|[^\w.])localhost`, which `e2e.localhost` does not match. But the server refuses the app's calls from any
origin but its public one (403), so nobody is signed in there. I therefore kept `localhost` and replaced the worker's one use of that test with `false` in the
scratch publish. It then took its production path: 1 or 2 worker requests before the heading, and not 283.

| With the rule, against without it | English, 12 pairs | Arabic, 8 pairs |
|---|---|---|
| First paint, median of the differences | -74 ms, 8 faster | -138 ms, 6 faster |
| Home heading | +55 ms, 3 faster | +113 ms, 3 faster |
| `client/sync` sent | +222 ms, 1 faster | +153 ms, 2 faster |

My bar, set before this run: the median and at least 10 of 12 pairs. Neither the first paint nor the heading meets it, and the heading leans the other way.

### Bytes (certain)

| | Before | After | Limit |
|---|---|---|---|
| Main bundle, Brotli | 184,654 B | 178,971 B (-5,683) | |
| Main bundle, gzip | 218,531 B | 211,380 B (-7,151) | |
| Initial JS, gzip KB | 243.93 | 236.98 | warns at 244, fails at 260 |
| Primary's first frame, gzip KB | 56.48 | 56.47 | 56.5 |
| Search route | 121.76 | 121.77 | 122 |
| Details route | 86.15 | 86.17 | 94.5 |
| Report studio | 105.59 | 105.61 | 106 |

The "before" column comes from the publish with the old tools. The bundler's own output does not depend on them as far as I can tell: a build with the same
old tools and only this change gave the same drop in the main bundle (691 to 671 kB raw). The other rows were not checked that way.

**Room won: about 7 KB in initial JS. None worth the name in the core library, the first frame or the search route**, which are still at their
limits. What was removed is Angular's code, and those three count ours. The blob fetcher's ceiling went down from 1 to 0.5 KB, and
its new chunk has one of 0.5.

**Warm launches (#20).** 60 pairs at `/1` with the CPU slowed showed no difference (+7 ms, 29 faster), but against that same starting publish, which also
read three more fonts from its cache. So they do not prove that the warm launch is no slower. The reason to expect it: the bundle is smaller, and nothing was added to a launch.

### What the main bundle holds, and why the rest stays

Gzip, approximate: Angular core 53 KB, router 20, CDK 20, `@angular/common` 13 (now about 6.5), our client state 12, rxjs 6,
the component library's English strings 3.5, transloco 3.4, dates 2.8, toasts 3.3. At the first paint about half of its bytes have not run.

| Piece | Why it stays |
|---|---|
| CDK overlay, about 13 KB | The home (its tiles' menu), search (its grid) and report pages import it themselves. Out of main, it would load with them: nothing won at `/`, and 13 KB on the search route, which has 0.24 KB of room. So `tm-toasts.ts` was not touched. |
| Display names, navigation, preferences, 1.5 to 2.7 KB each | The shell or the search route needs them. Moving them out of the primary entry point is a restructuring. |
| Copy diagnostics, 1.1 KB | It must write to the clipboard inside the press, and work after a lost chunk. |
| Toasts | They carry the lost-chunk messages. |
| `tslib` | rxjs imports it. |

The profile's two largest functions of ours are no waste. `tmScrollReach` triggers the frame's own single layout, a little early
(checked in a trace). The other, 420 ms at a quarter of the CPU's speed, is inside `TmLocalization`'s construction: **l10n, for PC-FB69 or later; not looked into.**

**For the owner, not touched:** on a cold launch `tm-session-flows` (3.5 KB) is asked for only once main runs, and
`/bff/user` goes out only after it has arrived. At Slow 4G that is one round trip. A preload may win it, but it is the session's start.

### What to examine hardest

1. The rule's scope: `core` and `module` packages, not specs or `tellma-core-tools`. The locale packages are outside it.
2. The default blob fetcher after a lost chunk, and for a caller outside an injection context.

### Checks

On the code after review 1:

- Package build, `size:check` ("bundle-size gate OK."), `typecheck`, `typecheck:emitted`, `lint`, and the E2E package's `typecheck`: passed.
  Acme Release publish, with its size limits: 0 errors, 0 warnings.
- Unit tests of the blob fetcher, the image and the file preview: 83 passed.
- **Still running when this was pushed:** `lint:test`, `api:check`, and the `core` unit tests of what I touched. All three passed on the first commit; since then
  only the second change was taken out, back to the files of 195afa100.
- `telemetry.spec` and `support.spec`, Chromium, English and Arabic, on the published host: all 22 passed, the three that failed before among them.
- **`keyboard-support.spec` ran along with them (the name matched) and 3 of its 4 tests failed in English; all 4 passed in Arabic.** Its log shows the same chunks held by the
  worker's `localhost` install, and it does not block the worker. I did not change it: it needs the same one line, `blockServiceWorker()`.
- **The Firefox `warm-launch` test that failed once: run three times on this build, passed three times.** The cause of the one failure is still unknown.

On the first commit, and still valid:

- `core` and `core-ui` unit tests whole, and the showcase's `image`, `avatar` and `file-preview` specs, Chromium (38 passed; they use the default fetcher's new chunk).
- The lint rule off: its scope test fails. The old import back: lint fails.
- 22 Acme browser spec files: 277 passed, 18 failed. Three were the held chunks, one the Firefox test. The other 14 were "within a second" limits of `warm-launch.spec`, at
  1.0 to 1.6 s on a busy machine. The starting build missed such limits too (12 of 44 tests failed, against 10 of 44), but that publish had the fault described above, so the comparison is weak.

Not run: the .NET tests (no .NET code changed), the other Acme specs, the showcase's other specs, `warm-launch.spec` as a whole on this build, and the nightly's own timings.

## Spec sentences to change

- Spec 0005 §7.1: the default fetcher's code over `HttpClient` loads at the first fetch.

## Review 1

### Findings

Read, not run (D-424): every scenario comes from reading the code. Paths under `src/` are `client/projects/core/tellma-core/src/`,
paths under `e2e/` are `distributions/acme/test/Tellma.Distro.Acme.E2E/`.
Counts: 0 blocking, 2 major, 4 minor.

#### Major

**R1-1. The cold-launch gain rests on a worker behaviour that production does not have.**
Notes, "In short" item 2, "Launch timings" and "What these do not prove"; `src/observe/tm-page-visits.ts:150-151`; `README.md:795-797` of `tellma-core`.
Angular's worker downloads the whole app at once only on a localhost scope. `scheduleInitialization` in
`client/node_modules/@angular/service-worker/ngsw-worker.js:2011-2025` tests `isLocalhost(scope)`; on any other host it queues the
download for idle: 5 s after the last request, at most 30 s (`:1491-1492`). The suite's own files say so: `e2e/README.md:408` and `e2e/support/acme.ts:570`.
The suite's only host is `https://localhost:<port>`. The notes do not name the host that was timed, but nothing suggests another.
*Consequence:* the 283 files that shared the link with the first page would, on a real host, mostly not have started. So:
- "-2.7 s, 10 of 10" is a localhost figure, and "nearly all of it should be change 2" makes nearly all of it unproven for production;
- "A real phone does [see the worker compete]" is not supported;
- posted on #58 as it stands, it would tell the owner that seconds were won that users may never see.

What does still compete on a real host is smaller: the worker's script and `ngsw.json`, and the chunks of the recents, the leader,
the updates, the telemetry, the contracts and the support host. The change itself agrees with the spec, so it can stay.
*Fix:* state the host. Time the pairs again on a scope the worker treats as production (`e2e.localhost` does not match its test), or
withdraw the figures from what is told on #58 and say that the gain on a real host is not known. Correct the code comment and the
README sentence, which give the whole app's download as the reason.

**R1-2. The "new item, not fixed" is that same localhost behaviour, already documented, not a product fault.**
Notes, "A new item, not fixed" and Checks (`telemetry.spec`, `support.spec`).
On localhost `initialize()` waits for the full download before any request is answered (`ngsw-worker.js:1917-1924`), which holds the page's
lazy chunks. On a real host it waits for `ngsw.json` alone. The notes call the cause "my reading of the logs, not proven", though
`e2e/README.md:408-420` explains it and gives the remedy.
*Consequence:* a false defect would be filed, "at any address", for users who cannot meet it. And three of the 18 failures stay open as
if they were the product's: `e2e/specs/telemetry.spec.ts:55` in two languages and `support.spec.ts:277` wait on lazy chunks just after a first load,
and neither blocks the worker. They can turn a CI round red.
*Fix:* drop the item, or restate it as the suite's. Call `blockServiceWorker()` for those two tests, as the README's rule says.

#### Minor

**R1-3. The work starts with the tenant's shell, not with its page.**
`src/observe/tm-page-visits.ts:153-161`; notes, line 108; `README.md:797`; test title at `e2e/specs/launch.spec.ts:261`.
The first settled navigation after `/` renders the shell and the route host's skeleton. The route host then waits for the page's chunk, the
cold entry's sync and the language (`src/routes/tm-route-host.ts:408-432`) before it creates the page. So the lazy work still runs beside the
home page's own chunk and sync, and "removes it from the first page of a launch at `/`" is not so. The browser test checks only that no worker is
there while `/bff/user` is held; it would pass if the worker registered before the home page showed.
This is what the spec asks ("first render" includes the skeleton), so the behaviour may stay.
*Fix:* say "the tenant's shell" in the test title, the README and the notes. If the page itself was meant, wait for the routed context to
leave `loading`, which this class already watches, and check the heading in the test.

**R1-4. The browser test's sign that "the idle work has run" is not one.**
`e2e/specs/launch.spec.ts:279-283`.
`/api/distribution-info` is requested by the launch page's constructor (`src/launch/tm-launch-redirect.ts:103` calls `revalidateUser()`, which reads
both documents at once, `src/state/launch/tm-launch-cache.ts:205`). It is not idle work, and it goes out before the page's render. Only the fixed 2 s
wait is left as evidence. If the rule broke, a slow runner that needs more than 2 s to load the updates chunk and settle would pass the test for the wrong reason.
*Fix:* correct the comment. After the launch page shows, wait for an idle callback in the page, and also assert that neither the updates chunk nor
`/ngsw-worker.js` was requested. The unit tests do hold the rule itself.

**R1-5. A launch that is slow or abandoned at `/` now reports nothing, and the notes do not say so.**
`src/app/tm-app-init.ts`, the `load` callback (`telemetry.start`, `tm-load-metrics`); notes, "What waits for it".
The telemetry front only holds calls until the pipeline starts, and the pipeline is what listens for `pagehide`. Before, it started at idle on the launch page.
Now it starts only after `/bff/user` has settled, which can take up to the 60 s watchdog, or longer with retries.
*Scenario:* on a poor link the user watches the skeleton for 10 s and closes the tab. The paint metrics, the errors and the visit that were sent
before are lost. Those are the cold launches #58 needs to hear about.
*Fix:* start the telemetry pipeline and the load metrics at idle on the launch page too, or record the loss as a choice in the notes. If a fix costs first-frame
bytes, recording it is enough.

**R1-6. "Spec sentences to change" leaves some out.**
Notes, last section. The same "after first render" is said in spec 0024 §5.3 ("The first install runs after first render") and §1's table of entry points, spec 0025 §1 and §7.2
("Loading the lazy parts"), and spec 0026 §1's table for the telemetry. If only §4.3 and §5.4 change, those read as the launch page's render again.
*Fix:* define "first render" once in 0024 §4.3, as not the launch page's, and name the other places as following it.

#### Checked, with nothing to report

- **Ways out of `/`.** A redirect in `canMatch`, a failed navigation, a guard's refusal (signed out or expired), the picker, and an offline or failed read
  (`revalidateUser()` never rejects) each settle a later navigation or a cancel, so the work runs, once. Going back to `/` later finds it already run.
  The one wait is the read itself (R1-5).
- **The rest that starts late.** The recents and the leader start as they do at a direct launch into a tenant. The load metrics read buffered entries. An update check loads its own entry point.
- **The blob fetcher.** The injector is captured in the factory, so no injection context is needed later. A lost chunk and a throwing client still reject and
  are logged in development. Aborts before, during and after the load behave as before. The public API is unchanged, and an app's own fetcher never reaches the module.
- **`tmUrlPath`.** The same expression as the five copies. The serializer's form gives the same result for every input: the rest is cut at the path's length.
- **The lint rule.** Its scope test would fail without the config block, and the old import is refused. The locale packages are outside it, as the notes say.
- **The other failures.** The 14 time limits were compared with the starting build. The Firefox failure is stated as unexplained and uncompared, which is plain;
  its launch is at `/tenants`, so the second change does not reach it. That it is not this batch's needs a run on the starting build.

### Responses

- **R1-1:** Accepted. Timed again with the worker on its production path: no gain, so the second change is out whole, with its tests. The old figures are withdrawn, and had a second fault of mine, a starting publish made with old build tools (notes, "Withdrawn").
- **R1-2:** Accepted. The item is dropped: it is the suite's `localhost` behaviour. `telemetry.spec` and the flows of `support.spec` that do not need the worker call `blockServiceWorker()`; the offline one, which warms the app up, keeps it.
- **R1-3:** Gone with the second change: the test, the README sentence and the notes that said "page" are removed.
- **R1-4:** Gone with the second change: the browser test is removed.
- **R1-5:** Resolved by the removal: the telemetry and the load metrics start at the launch page again.
- **R1-6:** Resolved by the removal: "first render" keeps its meaning, so the two sentences of spec 0024 are off the list.
