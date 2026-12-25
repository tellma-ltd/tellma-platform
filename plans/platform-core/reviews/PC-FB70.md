# PC-FB70: PC-F400, less code at the start, so launches get faster

## Implementer notes

PC-FB70 is one item, **PC-F400** (#58, #20). The diff starts at 195afa100. No `docs/` file changed.

### In short

Two changes. The second was not looked for; the launch profile showed it.

1. **About 7 KB of Angular's HTTP code is out of the main bundle.** The module was there whole, and never ran.
2. **On a cold launch at `/`, the service worker no longer installs before the page shows.** It used to start downloading the
   whole app (283 files, 1.3 MB) while the user still waited for the first page.

### What was wrong, and what it does now

**1. The dead module.** The default of `TM_BLOB_FETCHER` loaded `import('@angular/common/http')`, so that apps with a fetcher of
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

**2. The launch page counted as the first page.** The startup's later work waits for "the first page's render": the worker's
registration, the recents, the leader election, and at idle the telemetry, the Contracts chunk and the rest. On a cold launch
`/` shows the launch page (`tm-launch-redirect`), which reads the memberships and then navigates on. Its navigation ends like
any other, so the work started there, ahead of the shell. `TmPageVisits` now leaves a navigation that ends at `/` out; the work
starts with the page `/` leads to. The startup's own comment and spec 0024 §4.3 already said so.

- *What waits for it:* the worker's install, so offline use, starts a few seconds later on this one launch.
- *If the launch page cannot lead on:* a navigation that fails, or lands on the picker, runs the work. Covered by a test.
- *Not affected:* a warm launch, and any launch at another address. Neither renders the launch page.
- *`client/sync`:* its code and trigger (the tenant's entry) are unchanged. In the timings it is sent earlier, because the page
  it belongs to comes earlier.

**Also:** the bytes of the second change took the primary's first frame over its limit (56.52 KB of 56.5). Five primary files
each had their own copy of "a URL without its query and fragment", and the URL serializer a longer form of it. They now share
`tmUrlPath`, which brought it back to where it started.

### Bytes (certain)

| | Before | After | Limit |
|---|---|---|---|
| Main bundle, Brotli | 184,654 B | 179,230 B (-5,424) | |
| Main bundle, gzip | 216,442 B | 209,312 B (-7,130) | |
| Initial JS, gzip KB | 243.93 | 236.98 | warns at 244, fails at 260 |
| Primary's first frame, gzip KB | 56.48 | 56.48 | 56.5 |
| Search route | 121.76 | 121.77 | 122 |
| Details route | 86.15 | 86.17 | 94.5 |
| Core library (`.`) | 57.94 | 57.93 | 58 |

**Room won: 6.95 KB in initial JS. None in the core library, the first frame or the search route**, which are still at their
limits. What was removed is Angular's code, and those three count ours. The blob fetcher's ceiling went down from 1 to 0.5 KB, and
its new chunk has one of 0.5.

### Launch timings (noisy: four agents on the machine)

Pairs of launches, alternating between the starting build and the new one, with the CPU slowed four times. For the cold
launches the whole browser went through one shaped link (1.6 Mbps, 150 ms round trip) shared by the page and its worker.

| | Before (median) | After (median) | Median of the pairs' differences | Pairs faster |
|---|---|---|---|---|
| Cold, `/`, English: first paint | 9.6 s | 7.3 s | -2.7 s | 10 of 10 |
| Cold, `/`, English: home heading | 12.0 s | 10.0 s | -2.5 s | 10 of 10 |
| Cold, `/`, Arabic: first paint | 8.2 s | 5.9 s | -1.6 s | 6 of 6 |
| Cold, `/`, Arabic: home heading | 10.0 s | 7.7 s | -1.4 s | 5 of 6 |
| Warm, `/1`: heading | 2.54 s | 2.50 s | +0.007 s | 29 of 60 |

What these do not prove:

- **The seconds themselves.** The machine was busy, and the shaped link is a simple model that shares its rate evenly.
- **Which change gave how much.** They were timed together. By the size of the bytes alone, change 1 is worth roughly 30 ms of
  download at this rate, so nearly all of it should be change 2.
- **The nightly's cold launch (#58) may show much less.** DevTools slows the page's network but not the worker's, so that test
  never saw the worker compete for the link. A real phone does.
- **Warm launches (#20):** no difference found either way. Single pairs differed by up to 1.9 s, so a change of some tens of
  milliseconds would not show. Nothing was added to a warm launch but one comparison.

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

**A new item, not fixed:** on a first visit the worker takes control of the page as soon as it is installed, and then leaves the
page's next lazy chunks unanswered while it downloads the rest of the app. Two browser tests recorded it: 8 and 28 requests
waiting for over 5 s, with an empty `main` after a click on the wordmark, and an account menu that did not open within 5 s. The starting
build does the same: its log shows it twice, in the first of these tests. That the download is what holds them is my reading of the logs, not proven.
The second change here removes it from the first page of a launch at `/`; a click made during the install still meets it, at any address.

### What to examine hardest

1. `TmPageVisits`: that `/` is only ever the launch page (route table: `path: ''`, `TmLaunchRedirect`), and that every way out of it runs the work.
2. Whether anything relied on the recents, the leader or the updates starting at the launch page.
3. The rule's scope: `core` and `module` packages, not specs or `tellma-core-tools`. The locale packages are outside it.

### Checks

All on the final code unless said; after the final publish only comments, Markdown and the blob fetcher's two size ceilings changed.

- Package build, `size:check` ("bundle-size gate OK."), `typecheck`, `lint`, `lint:test` (674): passed. `api:check` and `typecheck:emitted`: passed.
- Unit tests, `core` and `core-ui` whole: passed. The other packages' unit tests were not run; nothing in them changed.
- Acme Release publish, with its size limits: 0 errors, 0 warnings. E2E `typecheck` and `lint`: passed.
- **Each rule taken out once.** The launch page counted as the first page again: three unit tests fail. The lint rule off: its scope
  test fails. The old import back: lint fails. The new browser test on the starting build: fails in English and Arabic; it passes now.
- **Browser specs, 22 files, Chromium in English and Arabic, the cross-engine tests also in Firefox and WebKit, on the published host: 277 passed, 6 skipped, 18 failed.** Not green, and not rerun to get there:
  - *14 are "within a second" limits in `warm-launch.spec`*, at 1.0 to 1.6 s, on a machine with some 100 Chrome processes.
  - *`telemetry.spec` (55) in both languages, and `support.spec` (277) in Arabic:* the held chunks described above.
  - *One Firefox `warm-launch` test:* "The operation was aborted" in `page.evaluate`, on `/tenants`, before its own checks. The browser had aborted
    the worker's request for `ngsw.json`. **Why, I did not find**, and I did not compare the starting build. The launch was at `/tenants`, where the second change alters nothing.
  - To tell my change from the machine, `warm-launch.spec` and `telemetry.spec` ran twice over on both builds, one after the other: the starting build failed 12 of 44,
    the final build 10 of 44. The failures are of the same two kinds, not always the same tests. So the limits fail on this machine without my change;
    the counts are too few to say more. `support.spec` was not compared.
- The showcase's `image`, `avatar` and `file-preview` specs, Chromium, on its optimized build: 38 passed. They use the default fetcher and its new chunk.
- Not run: the .NET tests (no .NET code changed), the other Acme specs, the showcase's other specs, and the nightly's own cold-launch timing (#58).

## Spec sentences to change

- Spec 0024 §4.3, step 4, and §5.4: say that the launch page at `/` is not the first render, so this work starts with the page it leads to.
- Spec 0005 §7.1: the default fetcher's code over `HttpClient` loads at the first fetch.
