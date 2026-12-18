# PC-FB24: Nightly triage fixes: admin language leak, apt 403, theme submenu, two quarantines, poll on restart

## Implementer notes

PC-FB24 is a fix batch of five items (D-517) from the 2026-12-17 nightly triage (D-548): PC-F241,
PC-F239, PC-F240, PC-F244 and PC-F245, worked in that order. It has no CHECKPOINTS.md entry; it is
scoped by the LEDGER rows and the brief. No item was dropped. No product code changed: every change
is e2e support, an e2e spec, the testing library's e2e helpers, the browser-install script or the
nightly workflow.

### PC-F241: the shared administrator's language leak (Windows nightly)

**Root cause, reproduced locally.** The leak needs a page that no service worker controls yet, as in
the CI log: the held `POST users/me/locale` failed with `net::ERR_FAILED` on the page's own document
loader at 3.616 s, before `about:blank` (3.638 s) and the close (3.649 s).

1. `releaseUserWrites` aborted the held writes while the page still ran.
2. To the app an aborted write is a network failure (`offline`). `TmLocaleWrite` keeps the change
   queued and plans a retry.
3. `releaseUserWrites` then left the page. The app's `pagehide` listener sent every queued write
   with `api.send`, a `keepalive` fetch meant to outlive the page.
4. That send reached the server past every route of the context: no `request` event saw it, and
   no route held or aborted it. Stopping the app's `pagehide` listeners stops the leak, which is
   what shows the path.
5. It landed after `restoreLanguage`'s own write. The restore only waited until its value read
   back once, so it passed, and the language stayed changed for every later flow.

With the worker allowed, the held request is the worker's. Aborting it makes NGSW answer the page
with a 504, which is a refusal rather than an offline failure, so nothing is queued again. That is
most likely why the leak showed only on the Windows runner. Its log shows the page's own document
loader sending the write, so no worker controlled that page.

Reproduced with the pin below and with scratch flows (not committed):
- The old release, page not controlled, write held in flight: the stored language changed in 4 of
  4 runs locally, and in all of a separate 4-run scratch.
- A second path, found while testing the fix: a write still in the app's 600 ms coalescing window
  when the flow ends. The release had not failed it, yet the app's `pagehide` still sent it the
  same unroutable way. With the abort-after-leave order alone, this leaked in 2 to 3 of 5
  chromium-ar runs. The old order hid it most of the time (4 of 4 clean), by timing only.

**The fix, at the cause (e2e support only):**
- `support/acme.ts`: two new helpers.
  - `quietDepartures(context)` adds an init script whose `pagehide` listener is the window's first,
    since an init script runs before the page's own scripts. Once the flow sets
    `__tmE2eQuietDeparture`, it calls `stopImmediatePropagation()`, so none of the app's own
    `pagehide` listeners runs.
  - `leaveHeldWrites(page, writes, held, outcome)` has one order for both release helpers:
    1. A failed test's page report.
    2. Set the quiet switch.
    3. `goto('about:blank')`, with the held writes still unanswered. A page's own held write ends
       with its document, and no app is left to take a failure for an offline server.
    4. Add the abort route, for a write the worker sends later.
    5. Abort the held writes.

  A capture-phase listener added at leave time was tried first and did not work: the app's earlier
  bubble listeners still ran (shown by an instrumented scratch run). The listener has to be the
  window's first, which an init script makes it.
- `support/entity.ts`: `holdUserWrites` calls `quietDepartures`, and `releaseUserWrites` is now
  `leaveHeldWrites` + close + `unrouteAll`.
- `support/shell.ts`: `holdPreferenceWrites` calls `quietDepartures`, and `closeHeld` (the pins'
  release) uses `leaveHeldWrites` too, since it had the same abort-while-alive order.
- `support/shell.ts`, `restoreLanguage`, also fail-safe as the brief asks:
  - After the restored value reads back, it reads again 1 s later.
  - If a late write changed it, it writes the restore again, waits until it reads back, and only
    then fails the flow.
  - So the flows after it start from the language this one found, and the flow that leaked is the
    one that fails.

**The pin**, in `specs/entity-language-switch.spec.ts`: "a page that ends in the middle of its
locale write".
- It runs under `serviceWorkers: 'block'`, so the page is uncontrolled as in CI.
- Two cases:
  - *while it is held*: the write was sent, and the flow ends while it is held.
  - *before it was sent*: the flow ends inside the 600 ms window.
- It reads the stored language 6 times over 3 s after `releaseUserWrites`, before the hook
  restores it.
- Without the fix (an uncommitted revert of `leaveHeldWrites` to the old order): *while it is
  held* failed 4 of 4 (chromium 2, chromium-ar 2), with the stored language changed.
- With only the reordering and no quieting, *before it was sent* failed 3 of 5 and then 2 of 5 in
  chromium-ar. So that case pins the quieting.
- With the fix: 20 of 20 at `--repeat-each 5` on chromium and chromium-ar.
- `chooseLanguage` (support/reports.ts) is split out of `switchLanguage`, so the pin can end the
  flow before the write leaves.
- The entity-language-switch `afterEach` skips the release for a flow that closed its page
  itself.
- `report-geometry.spec.ts`: the comment at the language test now says why the flow waits for the
  held write.

### PC-F239: the nightly's browser install (apt 403 from a third-party source)

- `eng/playwright-browsers/install-browsers.sh`, step 2 (OS dependencies): when `playwright
  install-deps` fails, the script reads the failing apt sources from the attempt's output. It
  matches `Err:N <uri>`, `The repository '<uri> …'`, `Failed to fetch <uri>/dists/…` and
  `GPG error: <uri> …`.
- When every failing source is a non-Ubuntu one, and each maps to its own file in
  `/etc/apt/sources.list.d` (a `.list` or `.sources` file that names it and no Ubuntu host):
  - The script moves those files aside (`<file>.install-browsers.disabled`; apt ignores the
    suffix) and warns, naming the sources and the files.
  - It retries at once. The set-aside retry is an extra attempt, outside the bounded retries.
  - An `EXIT` trap puts the files back however the script ends.
- An Ubuntu source's failure (`ubuntu.com` hosts, the runner's `mirror+file:` list, or any URI
  without a scheme) is never set aside. It takes the old bounded retries, and the probe decides as
  before.
- A failing third-party source inside `sources.list` itself is not set aside either: its file is
  Ubuntu's.
- The README's step 2 and the outcomes table describe the new row.
- `.github/workflows/nightly-tier.yml`, acme-e2e job:
  - The publish step now has a name and the id `publish`.
  - The cross-engine step runs only when `steps.publish.outcome == 'success'` (and not cancelled).
    A failed browser install or publish, which its own step already reports, skips it instead of
    failing it a second time on "no index.html".
- **continue-on-error on acme-e2e-quarantine: no change.** It already has job-level
  `continue-on-error: true`, as client-e2e-quarantine does. It has had it since the quarantine
  jobs landed, and it was present at 49656533706's commit.
  - A job with job-level `continue-on-error` still shows its own honest conclusion. A flaky-only
    result is "failure" under `failOnFlakyTests`.
  - That conclusion does not decide the run's verdict. This is the non-blocking intent of D-463,
    and the workflow's comment above client-e2e-quarantine says so.
  - The triage read the job's red mark as blocking.
- **Tested locally** in Docker (`mcr.microsoft.com/dotnet/sdk:10.0-resolute`, the runners' Ubuntu)
  with a fake Playwright CLI that runs a real `apt-get update`:
  - A third-party source that answers 404: set aside, installed on attempt 2, the file put back,
    exit 0.
  - An Ubuntu-host source failing: plain retries, then the "unavailable" warning, and the probe
    decides.
  - Both failing: nothing set aside.
  - A third-party source in `sources.list`: nothing set aside.
  - A clean run: installed on attempt 1.
  - The parser was also run over the failing CI job's real apt lines: it picks out
    `https://packages.microsoft.com/ubuntu/26.04/prod` as third-party, and treats
    `*.ec2.archive.ubuntu.com`, `azure.archive.ubuntu.com` and `mirror+file:` URIs as Ubuntu's.
  - `bash -n` passes. shellcheck is not installed here.
  - The workflow parses as YAML.
- **What only CI can show:** the real runner's sudo, its `microsoft-prod.list` answering 403
  "no longer signed", and the cross-engine step's skip.

### PC-F240: shell-feedback's theme probe after the Theme submenu

- PC-HT02 moved System/Light/Dark into a Theme submenu of the session menu, and a choice there
  closes the menu (`tm-session-menu.spec.ts` pins the close).
- The spec now opens the submenu the way the session-menu specs do: the `Theme` menuitem by its
  leading name.
- It waits for the Dark radio, then arms `watchFrame` on the click, so the frame measured is still
  the one after the theme input.
- The old Escape press is gone, since the choice closes the menu. The test still checks the menu
  is hidden.
- `ShellText` gains `theme` (en "Theme", ar "المظهر", from the Arabic shell strings).
- Ran on chromium and chromium-ar ×3 (6 of 6) with `--grep`, and again in the final touched-spec
  run.

### PC-F244: two quarantines

**(a) Client `pivot.spec.ts` "scrolling the large cube…"**
- Quarantined with `@quarantine` and a comment: the CI symptom, and what a step's time holds.
- The test now records every step's time, sorted, as a test annotation, so the nightly quarantine
  job's report carries the distribution.
- Measured locally on Windows: see "Pivot scroll measurement" below. There, the harness's own
  floor is about 47 ms with a wheel, and the scroll's own work about 10 ms. The runner's floor is
  not known; since fix 1 the test records it.
- The budget's source:
  - No spec states a wheel-to-frame bound for the pivot. Spec 0034's pivot sections set none, and
    PC-193's "done when" names none.
  - The 50 ms is spec 0004 §16's "Scroll produces no long task > 50ms" and 0023's "no long task
    over 50 ms while scrolling". Those bound a long task, not this step.
  - This step runs from a page evaluation before the wheel to the second animation frame after it:
    a protocol round trip, the wheel's dispatch, the scroll's work, then up to two frame intervals
    (16.7 to 33.3 ms) before the second rAF.
  - PLAN §6 asks timing assertions to carry a CI multiplier; this one has none.
- The proposal for Ahmad is in "Decisions for the orchestrator" below.
- **Ahmad's ruling (fix 1): option 1.** The test now asserts the specs' own rule, no long task
  over 50 ms while the large cube scrolls, with no CI multiplier. A buffered `longtask`
  `PerformanceObserver` starts just before the first wheel and is read, pending records included,
  once the last step settles; only tasks that start from that mark count. The step times and both
  harness controls stay as annotations, for information. Other engines skip the test with a
  reason, since `longtask` entries are Chromium's alone.
- It is still quarantined: on chromium ×10 against the production build it passed 8 of 10. One
  failure saw a long task of 51 ms, the other six of 52 to 74 ms: a product finding, with trace
  evidence in fix 1.

**(b) Acme `report-keyboard.spec.ts` "a text and a Guid parameter are set from their keys"**
- Quarantined only.
- The comment is limited to the symptom and the Chromium cause, as warm-launch's reports-page
  quarantine words it.

### PC-F245: polls of the boot facts over a page that navigates

- Done in the testing library, once, rather than at each poll site. `tmBootFacts`
  (`@tellma/core-testing/e2e`, tm-app.ts) catches a read that a navigation ended. It answers "not
  yet", every member `null`, and rethrows any other failure: a closed page, a detached frame, a
  script error.
- Playwright words that error the same in every engine: "Execution context was destroyed".
- The test lives in `ɵtmNavigationEnded` (tm-e2e-wire.ts, internal, not exported from the public
  API, so `api:check` is unchanged). Its unit test in tm-e2e-wire.spec.ts covers both wordings and
  five failures that must still end a poll.
- **Sites fixed by this one change** (every `expect.poll`/`toPass` over `tmBootFacts`):
  - Core-testing: `warmUp`'s and `openTabs`' boot polls (tm-app.ts).
  - Acme support: `details.ts` `openTenant`, `tabs.ts` `openTab`.
  - Acme specs:
    - session.spec.ts: the failing poll at :176, and :162 and :195.
    - device-zone.spec.ts:338.
    - keyboard-errors.spec.ts:56.
    - type-to-search.spec.ts:90.
- **Sites checked and left alone.** Each reads a page that does not navigate while it polls, or
  is not an evaluation:
  - launch.spec.ts:241 (`tmBootRecord`).
  - `tmStoredDocs` polls in multi-tab.spec.ts:830 and tree-rtl.spec.ts:145.
  - attention.ts:689.
  - tabs.ts:814 (a visibility read).
  - shell.ts `shownFrame`.
  - reports.ts:772.
  - tabs.ts:304.

### Deviations

- **Spec 0027 §10.1's theme rows**: the spec has the theme as a top-level `keepOpen` radio group of
  the session menu. PC-HT02 (Ahmad's human testing) moved it into a Theme submenu whose choice
  closes the menu. The spec test follows the code, and the spec's text is left as PC-HT02 left it.
- **`tmBootFacts` semantics** (corrected in fix 1, see R1-3): commit 1 made `tmBootFacts` answer
  `null`s while a navigation replaces the document. That was wrong for its one-shot readers, about
  18 sites. Fix 1 restores `tmBootFacts`' throw and adds `tmPolledBootFacts` for polls, which is
  the one public addition.
- **acme-e2e-quarantine**: not changed. It already has job-level `continue-on-error` (see
  PC-F239).
- **No budget change** for the pivot scroll test (a proposal, below).

### Open risks

- `quietDepartures` takes effect only on a document loaded after the hold was set. A flow that
  holds writes after its page loaded the app keeps the old exposure for that one document; the
  next navigation is covered.
  - Every `holdUserWrites` and `holdPreferenceWrites` call site I checked holds before the
    navigation it acts on. keyboard-only.spec.ts holds after `warmUp`, then navigates to the
    customers page.
- A failed test's page report dispatches a `pagehide` of its own while the app still runs (it has
  the app flush its telemetry). That flush can send a queued write past the routes.
  `restoreLanguage`'s settle check then puts the language back and fails the flow, which has
  already failed. `closeHeld`'s pin delete runs after it.
- The stopped `pagehide` also skips the app's other departure work on a page the flow is done
  with: draft flush, leader resign, telemetry. Nothing reads those after the page goes.
- install-browsers.sh's set-aside path has never run on a real runner.
- The theme probe's frame now follows a submenu open. The click on Dark is still the input whose
  next frame is measured.

### What reviewers should examine hardest

- `leaveHeldWrites`' order, and whether any held-write flow still has a path where the app sees a
  failure while alive or sends at `pagehide`. That includes `closeHeld` with its pins delete, and
  page-watch.spec's hook tests.
- The init-script listener's precedence argument: it is registered before any page script, so it
  is the window's first `pagehide` listener.
- `failed_apt_sources` / `is_ubuntu_source` / `apt_source_files` in install-browsers.sh, against
  other apt failure wordings, `.sources` deb822 files, and a mirror list.
- `tmBootFacts`' catch: that it swallows only the navigation case.

### Decisions for the orchestrator

1. **The pivot scroll budget, for Ahmad. Ruled in fix 1: option 1, the long-task rule, applied;
   see fix 1 for the 8-of-10 result and why the test stays quarantined.** Replace the wheel-to-second-frame median bound with
   what the specs state: no long task over 50 ms while the large cube scrolls (spec 0004 §16, spec
   0023's tiles row).
   - Collect `longtask` entries with a `PerformanceObserver` over the same 60 wheel steps and
     expect none over 50 ms.
   - If a per-step time is still wanted, measure it against the same page's wheel-without-scroll
     floor and bound the difference by one frame (16.7 ms) at the median, with a CI multiplier per
     PLAN §6.
   - Locally on Windows the difference is about 10 ms. The runner's floor is not known: the
     quarantined test now records both harness controls as annotations, so the nightly quarantine
     job reports the runner's own floor beside its steps.
   - The test stays quarantined until then.
2. **acme-e2e-quarantine's continue-on-error**: the triage's premise was wrong, so no change. The
   job already has it, as client-e2e-quarantine does. A red quarantine job on flaky-only results is
   its own honest conclusion and does not decide the run. If the LEDGER row still lists this
   sub-item, it can be closed as "already so".

### Pivot scroll measurement

Measured on this Windows machine only; the runner's floor is not known (see fix 1, R1-4):
- The showcase's production build (CI=1), chromium.
- `--repeat-each 10 --retries 0 --workers 1`, 60 steps per run, read from the new annotation.

| What | Median step | 0.95 quantile | Min |
| --- | --- | --- | --- |
| The test as written, large cube (10 runs, 600 steps) | 54.3 to 61.1 ms per run, pooled 57.0 | 68.5 to 80.8 per run, pooled 72.8 | 37 to 42 |
| Scratch control: same loop, no wheel (5 runs) | 29.7 to 30.3 | 31.0 to 32.0 | 16 to 26 |
| Scratch control: same loop, a wheel over a point the pivot does not scroll (5 runs) | 46.6 to 47.3 | 48.0 to 49.2 | 34 to 41 |

The scratch controls were run from an uncommitted copy of the spec and then removed.

Reading:
- The measurement alone costs about 30 ms: two evaluations and two frames.
- `mouse.wheel` adds about another frame (about 17 ms), because Chromium acknowledges a wheel at a
  frame. So the harness floor is about 47 ms before the pivot does any work.
- The large cube's own scroll work is about 10 ms a step (57 minus 47). That fits inside a frame,
  and the 0.95 quantile is well inside its 120 ms bound.
- On this machine the median bound of 50 leaves about 3 ms of margin over the floor, and the test
  failed 10 of 10 here on the median. The bound has no margin here; the scroll does not cost 50 ms.
- The runner's 50.7 ms median would fit the same reading if its floor is similar, but that is an
  inference: its floor was not measured. A wheel the pivot does not take also skips the
  scroller's own main-thread wheel handling, so that control prices the harness, not every cost
  of a wheel the pivot does take.

### Tests run (all local, Windows)

All runs below were local, on Windows.

**Acme E2E**
- Lint (prettier check): pass.
- Typecheck: pass.

**Client**
- `pnpm run lint` (eslint and stylelint): pass.
- `pnpm run typecheck`: pass.
- `pnpm run typecheck:emitted`: pass.
- `pnpm run api:check`: pass, no surface change.
- `pnpm exec ng test core-testing`: 12 files, 83 tests, pass.
- Prettier on the changed client files: only the changed lines differed, and they now match.
  pivot.spec.ts was not prettier-clean at HEAD; its changed lines follow the file's style.

**Not run, and why**
- `lint:test`: client/tools did not change.
- The Acme unit tests: the change is in `@tellma/core-testing`'s e2e entry, which no Acme page
  imports.
- size:check and the Acme Release build: no product code or budgeted entry changed.
- dotnet build, format and test: no .NET file changed.

**Environment**
- LocalDB on this machine does not start ("SQL Server process failed to start"). Every Acme run
  used `TELLMA_E2E_SQL=container`, a fresh SQL Server container for each run, and the slot's
  built Acme client (`TELLMA_E2E_WEBROOT`).
- No database was dropped.

**The PC-F241 pin**, `--grep "middle of its locale write" --retries 0 --workers 1`:
- Without the fix (an uncommitted revert of `leaveHeldWrites` to the old order), chromium and
  chromium-ar ×2: *while it is held* failed 4 of 4, the stored language changed. *Before it was
  sent* passed 4 of 4.
- With the reorder but without the departure quieting, chromium and chromium-ar ×5: *before it
  was sent* failed 3 of 5, then 2 of 5 in a second run, chromium-ar only.
- With the fix, chromium and chromium-ar `--repeat-each 5`: 20 of 20 passed.

**Touched Acme specs**, on chromium and chromium-ar, `--repeat-each 3 --retries 0 --workers 1
--grep-invert @quarantine`:
- entity-language-switch, report-geometry, page-watch, view-toggle (which uses `closeHeld`),
  session (PC-F245's site) and shell-feedback (PC-F240; @perf, included by file).
- 162 passed. 6 skipped: session.spec.ts:307, skipped in the spec itself.

**PC-F240 on its own**: shell-feedback, chromium and chromium-ar ×3, before the later support
changes: 6 of 6.

**PC-F244 (b)**: report-keyboard's quarantined test, chromium and chromium-ar ×3:
6 of 6 passed (the title change only; it still runs under its new tag).

**PC-F244 (a)**: pivot.spec.ts's quarantined test, CI=1, chromium ×10: failed 10 of 10 on its
median bound. That is the measurement above, and why it is quarantined.

**PC-F239**: install-browsers.sh in Docker, five scenarios (above); `bash -n`; YAML parse of
nightly-tier.yml.

## Review 1

Reviewed edb17ac4 by reading the diff, the touched specs and helpers, their callers, the app's
`pagehide` listeners (TmLocaleWrite, TmPreferences, drafts, leader, tab bus, telemetry, page visits)
and the nightly workflow. No build or test was run (D-424). Counts: 0 blocking, 1 major, 4 minor.

Checked and found sound, so not raised:
- PC-F241 cause. The "while it is held" pin fails on the old order and passes on the new one, and it
  matches the code: writes stay with the worker (tm-api-wire.ts:14-26), so only an uncontrolled page
  turns the abort into an offline failure that `TmLocaleWrite` queues and then sends from its
  `pagehide` (tm-locale-write.ts:168). Every app `pagehide` listener is a non-capture listener on
  `window`, so the init script's listener does run first. The switch is set only by
  `leaveHeldWrites`, after `reportIfFailed`, so page-watch's synthetic `pagehide` and flows that hold
  nothing are unaffected. Preferences' `visibilitychange` flush is an ordinary routed write: it is
  either held and spliced, or caught by the abort route added before the splice. Every hold call
  site checked holds before the navigation it acts on, including dashboard-geometry, whose
  `openTenant` loads before the hold but whose language test navigates afterwards. "Before it was
  sent" passes on the old release by design: it pins the quieting, and catches a regression of it
  in about half of chromium-ar runs, which the notes state.
- PC-F239. `set -o pipefail` keeps `install-deps | tee` honest. The parser handles `Err:N`,
  `The repository '…'`, `Failed to fetch …/dists/` and `GPG error:`. Pool fetches and
  `W: Some index files…` yield no source. A scheme-less (`mirror+file:`) URI and any file that
  names `ubuntu.com` or `apt-mirrors.txt` are never set aside. The set-aside loop ends because a
  renamed file no longer globs. The set-aside block has no `set -e` traps (every risky command is
  in an `if` or `||`). The `EXIT` trap covers every exit after line 129. apt ignores the
  `.disabled` suffix silently. Linux-only in CI, and the Linux block is skipped elsewhere, which
  is acceptable. The cross-engine condition `!cancelled() && steps.publish.outcome == 'success'`
  skips on a failed install (publish then `skipped`) and still runs after failed gates. Confirmed:
  acme-e2e-quarantine has job-level `continue-on-error: true` (nightly-tier.yml:690), present since
  8cbd4e1a (PC-F129), so that sub-item is already so.
- PC-F240. `watchFrame` is armed after the submenu is open and Dark is visible, so the measured
  frame is the one after the Dark click alone. The submenu's closing is asserted. The Arabic
  "المظهر" matches strings-shell-ar.ts:127. The spec departure is D-526's (row 5 of 0027 §10.1).
- PC-F244. Both are tagged `@quarantine` in the title, as the suite does. They are out of every
  gated step (ci.yml:299/444, nightly-tier.yml:391/548/620) and run ten times in the quarantine
  jobs. The Flaky rows exist (LEDGER). No budget changed.
- PC-F245. The match is the substring Playwright's Chromium and Firefox rewrites both produce
  ("Execution context was destroyed, most likely because of a navigation"), and WebKit's
  "Execution context was destroyed." contains it. A closed page, a detached frame or a script
  error are rethrown. Because `expect.poll` rethrows a generator's throw, the next read after a
  close still ends the poll at once. Every poll site listed in the notes now reads "not yet". No
  public surface changed (`ɵtmNavigationEnded` is not exported from public-api.ts), and the new
  declarations carry TSDoc with no PC ids or plans/ paths.

### Findings

**R1-1 (major): `leaveHeldWrites` now runs two throwing calls before the aborts, so on a failed
flow's error path the held writes are never aborted and the language restore is skipped.**
- distributions/acme/test/Tellma.Distro.Acme.E2E/support/acme.ts:426-435. The old order put the
  abort route and the held aborts first, before anything that could throw. Now
  `page.evaluate(...)` (:426) and `page.goto('about:blank')` (:433) run first. Either can throw
  on exactly the pages a failed test leaves behind:
  - "Target crashed".
  - "Execution context was destroyed", when the failed test left a navigation in flight (the
    error PC-F245 is about).
  - A goto timeout on a hung page.
- The function then exits with `held` still paused and no abort route in place. By this helper's
  own premise, "a write still paused when its page closes goes on to the server too", and the
  fixture closes the page next.
- In every language flow the release and the restore run in sequence with no `finally`:
  - entity-language-switch.spec.ts:77→80.
  - report-geometry.spec.ts:108-109 (`endFlow`).
  - dashboard-geometry.spec.ts:233-234.

  So a throwing release also skips `restoreLanguage`, and its new settle check never runs. That is
  the PC-F241 cascade (the shared admin left in the other language for every later flow) on a
  path this change opened.
- Suggested fix:
  - In `leaveHeldWrites`, wrap the quiet switch and the goto in `try { … } finally { add the abort
    route; abort held.splice(0) }`.
  - Make the switch's evaluate tolerant (`.catch(() => undefined)`). A document that a navigation
    replaced has no queued write.
  - In the three hooks, run `restoreLanguage` in a `finally` after the release.

**R1-2 (minor): `restoreLanguage`'s fail-safe misses a late write that lands between the restore's
POST and its read-back.**
- distributions/acme/test/Tellma.Distro.Acme.E2E/support/shell.ts:432-450. Suppose the departed
  page's write lands after `restore()`'s POST but before the poll reads the value back:
  - The stored value is now the other language, and the poll at :437-440 reads it until the
    expect timeout.
  - The poll throws, and the second `restore()` at :448 is never reached.
  - The flow fails, but the language stays changed for the flows after it.

  That defeats the stated aim that "the flows after it start from the language this one found".
  The window is narrow, a few ms after the POST, but it is the same kind of race that caused
  PC-F241.
- Suggested fix: on a failed read-back, re-post before failing. Either catch the first poll's
  failure and run `restore()` once more before rethrowing, or poll a function that re-posts
  whenever it reads the wrong value. Then keep the settle read.

**R1-3 (minor): the `tmBootFacts` deviation says "No caller relies on it: every caller polls", which
is not so.**
- client/projects/core/tellma-core-testing/e2e/tm-app.ts:107-127, and the Deviations in the commit
  message and the review file. About 18 call sites read the facts once, not in a poll:
  - tm-app.ts:241, warmUp's `const { sub }`.
  - launch.spec.ts:52, 156, 171, 208, 225, 260.
  - session.spec.ts:102, 138, 148.
  - automatic-entries.spec.ts:47, 76, 112.
  - device-zone.spec.ts:238 (`sub!`).
  - multi-tab.spec.ts:827.
  - report-keyboard.spec.ts:68.
  - attention.ts:631.
  - smoke.spec.ts:64.
- On a navigation race these now get `null`s instead of the clear "Execution context was
  destroyed". None passes falsely, because each one expects a non-null value. But a failure now
  surfaces somewhere misleading. warmUp:241 builds the partition `u:null/t1` and then spends its
  whole 60 s on "the client store holds the launch documents". `sub!` turns into the string
  `null`.
- Suggested fix:
  - Correct the deviation in the review file, and in any later commit message.
  - Either accept the trade-off explicitly, or keep the "not yet" answer to the polls: an internal
    variant for `warmUp`/`openTabs`/Acme polls, with `tmBootFacts` keeping its throw. Making
    warmUp:241's read part of the poll before it would also remove the worst case.

**R1-4 (minor): the pivot study puts this Windows machine's harness floor on the Linux runner.**
- plans/platform-core/reviews/PC-FB24.md "Pivot scroll measurement" and Decision 1. The controls
  are a sound method: the same loop without a wheel, and a wheel over a point the pivot does not
  scroll. They isolate the scroll's own share (about 10 ms) on one machine.
- But every figure is from local Windows, where the test's median is 57 ms. The runner's failing
  median was 50.7 ms, so its floor is not known. "The ~50 ms the runner measured is mostly the
  harness" is an inference, not a runner measurement.
- One caveat on the control: a wheel the pivot does not scroll may skip the scroller's
  main-thread wheel handling. That is fine for attributing cost to the pivot, but it makes "floor"
  an upper estimate of pure harness time.
- Suggested fix: say in Decision 1 that the floor was measured locally. If Ahmad wants runner
  numbers before he decides, add the no-wheel control's per-step times as a second annotation in
  the quarantined test, so the nightly quarantine job reports both. The longtask proposal stands
  either way.

**R1-5 (minor): the changed release helpers' nightly-only callers were neither run locally nor
covered by the PR gate (PLAN §7.1 item 4).**
- `leaveHeldWrites`/`quietDepartures` now sit under every `releaseUserWrites`/`closeHeld` flow,
  about 25 specs. The local run covered six. The untagged callers will run in the integrate's PR
  tier. The `@perf`/`@nightly` callers run only in the nightly:
  - multi-tab.spec.ts:749's preference `@perf` flow.
  - search-feedback.spec.ts.
  - dashboard-feedback/axe/widths `@nightly` cases.
  - shell-responsive.spec.ts's tagged case.

  So the first proof for them would be platform-core's nightly, which is what PC-F240 and PC-F241
  came from.
- Suggested fix: run those callers locally (chromium, chromium-ar, `--grep "@perf|@nightly"` on
  those files), or dispatch nightly-tier on pc/PC-FB24 (its acme jobs accept a workflow_dispatch
  on pc/ branches) before integrating.

Also noted, with no change needed now: `is_ubuntu_source` (install-browsers.sh:57-60) strips the
port before the userinfo, so a `https://user:pass@x.ubuntu.com/…` URI parses its host as `user`.
That is harmless today, because `apt_source_files` independently refuses any file that names
`ubuntu.com`. Swapping the two `host=${host…}` lines would make the function correct on its own.

### Responses

- R1-1: fixed in df79ce5d.
- R1-2: fixed in df79ce5d.
- R1-3: fixed in df79ce5d.
- R1-4: fixed in df79ce5d.
- R1-5: fixed in df79ce5d (run locally; results in fix 1).
- Also noted (`is_ubuntu_source`): fixed in df79ce5d.

All five findings and the "also noted" item are fixed in fix 1, below. R1-3 took the reviewer's
second option: `tmBootFacts` throws again, and a new `tmPolledBootFacts` carries the "not yet"
answer for polls.

## Fix 1

Changes per finding, then Ahmad's pivot ruling, then the checks. Everything ran locally, on
Windows.

### R1-1: a failed flow still aborts its held writes and restores the language

- `leaveHeldWrites` (support/acme.ts): the failure report, the quiet switch and the goto run in a
  `try`; the abort route and the held aborts run in its `finally`. The switch's evaluate and the
  goto each swallow their own error, since a crashed, closed or navigating page has no queued
  write left to quiet, and the abort route and each abort swallow theirs too, so one failure
  cannot skip the next step.
- The three language hooks run the restore in a `finally` after the release:
  - entity-language-switch's `afterEach`.
  - report-geometry's `endFlow`.
  - dashboard-geometry's `afterEach`, which nests delete → release → restore so each step runs
    however the one before it ends. Its `language` is now `undefined` until the flow reads it, so
    a flow that failed before its read restores nothing rather than a stale value.
- Other release→restore pairs: `restoreLanguage` has no other caller. language-errors aborts
  locale writes on the shared administrator with no restore; it was checked and left as is,
  since `warmUp` leaves its page under the service worker, which answers an aborted write with a
  504 refusal, and a refusal is not requeued.
- The pin: entity-language-switch's "a page that ends in the middle of its locale write" gained an
  *after a crash* case (Chromium only). The page crashes (`chrome://crash`) with its write held,
  then the release runs; the case expects every held write aborted and the stored language
  unchanged over six reads.
  - Against commit 1's `acme.ts` (an uncommitted revert, then restored): *after a crash* failed
    4 of 4 on chromium and chromium-ar, "page.evaluate: Target crashed" thrown from
    `leaveHeldWrites`, in the test and again in the `afterEach`.
  - With the fix, all three moments, chromium and chromium-ar, `--repeat-each 5`: 30 of 30.

### R1-2: `restoreLanguage` posts again when a late write lands first

- `restoreLanguage` (support/shell.ts): when the first read-back poll fails, it reads the stored
  value once more. If that is still the restored language, the poll's own error is rethrown.
  Otherwise the other value is a late write: it is kept as `late`, as a write after the settle is.
- Either way, a late write is posted over once more and polled back ("restored again"), and only
  then does the flow fail, on "the stored language a write of this flow's pages left after the
  restore, now put back". So the flow that leaked still fails by name, and the flows after it
  start from the language it found.

### R1-3: one-shot boot-fact reads fail at once again

- `tmBootFacts` is back to commit 1's base: a plain `page.evaluate`, so a read that a navigation
  ends throws ("Execution context was destroyed"). Its TSDoc says so and points polls to the new
  `tmPolledBootFacts`.
- `tmPolledBootFacts` (new public export of `@tellma/core-testing/e2e`) answers the "not yet"
  facts while a navigation replaces the document, and rethrows any other error. It is used by the
  polls only:
  - `warmUp`'s first poll and `openTabs`' poll (tm-app.ts).
  - Acme: support/details.ts, support/tabs.ts, device-zone's poll, keyboard-errors,
    type-to-search, and session's two polls.
- warmUp's one-shot `const { sub }` read, and the other one-shot sites the review listed, use
  `tmBootFacts`, so they fail at once with the real error instead of a misleading wait.
- The API golden (client/api/core-testing.e2e.api.md) gains the one line for `tmPolledBootFacts`;
  read and approved.
- The deviation text in "Deviations" above is corrected.

### R1-4: the measured floor is local; the runner's is recorded

- The PC-F244 text, Decision 1 and "Pivot scroll measurement" now say the 47 ms floor was
  measured locally on Windows and that the runner's floor is not known, and give the control's
  caveat.
- The test records both controls as annotations ("harness floor, no input" and "harness floor, a
  wheel the pivot does not take"), after the scroll so a page scroll cannot move them. The nightly
  quarantine job therefore reports the runner's own floor beside its steps.

### Ahmad's ruling on the pivot budget (PC-F244 (a)): option 1

- client/e2e/specs/pivot.spec.ts: the test asserts that no long task over 50 ms runs while the
  large cube scrolls (spec 0004 §16, spec 0023 §12's tiles row). It has no CI multiplier.
  - A buffered `longtask` `PerformanceObserver` starts just before the first wheel; after the
    last step settles, its pending records are taken, and only tasks that start from that mark
    count (a buffered observer also hands over the page's load).
  - The step times and both harness controls stay as annotations, for information only.
  - The wheel-to-second-frame median and 0.95-quantile bounds are gone.
  - Other engines: the test skips with the reason that `longtask` entries are Chromium's alone.
    No fallback, since none would measure the same thing.
- Result, chromium ×10, CI=1 (production build), `--retries 0 --workers 1`: **8 of 10 passed**.
  One failure saw one long task, of 51 ms; the other saw six, of 70, 74, 52, 54, 54 and 64 ms
  (its step times ran slow too: median 58 ms, max 107). So the quarantine stays, with the reason
  in the test's comment.
- **Product finding, with trace evidence.** A scratch copy of the test (not committed) traced 12
  runs with Chromium's timeline categories. Tracing inflates the tasks, so it was used only to
  attribute them, not to count them.
  - Every long task over 50 ms on the renderer's main thread is one frame after a wheel step:
    the framework's change detection in an animation-frame callback (the scheduler's callback in
    the production main chunk), about 20 to 27 ms under tracing, then the frame's style, layout,
    paint and pre-paint of the cube's newly rendered window (layout about 6 to 13 ms, paint
    about 10 to 17 ms, style and pre-paint about 4 ms each).
  - Untraced, 8 of 10 runs saw no long task at all, so the frame usually stays under 50 ms and
    crosses it in some runs, by 1 to 24 ms.
  - Candidate fix row: the large cube's scroll frame now and then exceeds the 50 ms long-task
    budget (2 of 10 runs locally, up to 74 ms); cut its change-detection or render cost.
- Per the ruling, the limit was not loosened.

### R1-5: the changed helpers' nightly and perf callers, run locally

- chromium and chromium-ar, `--grep "@perf|@nightly" --grep-invert @quarantine --retries 0
  --workers 1`, on dashboard-axe, dashboard-feedback, dashboard-geometry, dashboard-widths,
  expression-editor, multi-tab (its :592, :749, :946, :971 and :1013 cases), prefs-apply,
  search-feedback and shell-responsive: those are every spec that calls `releaseUserWrites`,
  `closeHeld` or `restoreLanguage` and has a `@perf` or `@nightly` case.
  - 57 tests: 48 passed, 9 skipped, 0 failed.
  - The 9 skips are dashboard-geometry's per-language cases skipping the other project's
    language, in the spec itself.
  - search-feedback's "Enter on the highlighted row…" is a declared `test.fail()` (a known gap)
    and failed as expected on both projects; it counts among the passes.
- The untagged callers that changed behaviour, on top of the touched specs: page-watch,
  view-toggle (`closeHeld`) and shell-feedback, chromium and chromium-ar `--repeat-each 3`:
  60 of 60 passed.
- No failure in these runs was caused by the change, and none needed a candidate row.

### Also noted: `is_ubuntu_source`'s credential URIs

- A one-line change, so fixed: the userinfo is stripped before the port
  (eng/playwright-browsers/install-browsers.sh). `https://user:pass@x.ubuntu.com/…` now parses as
  Ubuntu, and `https://evil.com/…` still as third-party (checked with a small harness); `bash -n`
  passes.

### Checks

**Acme E2E**
- Lint (prettier check): pass. Typecheck: pass.

**Client**
- `pnpm run lint`, `pnpm run typecheck`, `pnpm run typecheck:emitted`: pass.
- `pnpm run api:check`: drift on core-testing.e2e.api.md, the one `tmPolledBootFacts` line; read,
  then `pnpm run api:approve`.
- `pnpm exec ng test core-testing`: 12 files, 83 tests, pass.
- Prettier on the changed client files: the changed lines match. pivot.spec.ts is still not
  prettier-clean outside them, as at HEAD.

**Touched Acme specs**, chromium and chromium-ar, `--repeat-each 3 --retries 0 --workers 1
--grep-invert "@quarantine|@nightly|@perf"`: entity-language-switch, report-geometry,
dashboard-geometry, device-zone, keyboard-errors, type-to-search, session.
- 198 tests: 176 passed, 21 skipped (in the specs themselves), 1 failed.
- The passes include dashboard-geometry's "the page's header keeps its rows…", a declared
  `test.fail()` (the open title-row shift), which failed as expected 6 of 6.
- **The one failure**: dashboard-geometry "the tiles keep their boxes across the skeleton, the
  data, a silent refresh and two failures, with no shift", chromium, third repeat: "after the
  data: the page shifted", a 0.0000132 shift at 1,373 ms, the attention rows' end spans widening
  from 56 to 63 px (`span.tm-attention-row__end`).
  - The assertion and the shift are in the test body, at the data's landing; fix 1 changed only
    the hooks around it.
  - The same case on commit 1's base specs and support (6c235b7d, a temporary checkout, then
    restored byte for byte), chromium and chromium-ar ×3: 6 of 6 passed. So 1 in 12 runs overall,
    not tied to either version.
  - Candidate fix row: dashboard-geometry's tile-boxes case sees, now and then, a tiny shift
    when the attention rows' end text widens after the data lands.

**Not run, and why**
- `lint:test`, the Acme unit tests, size:check, the Acme Release build, and dotnet: nothing they
  cover changed.

**Environment**: every Acme run used `TELLMA_E2E_SQL=container` (a fresh SQL Server container per
run) and the slot's built Acme client. No database was dropped.

## Integrate

### What merged

- origin/platform-core at 83eee5e7, into pc/PC-FB24 at df79ce5d (fix 1). No conflict.
- The incoming commits touch plans/ only: DECISIONS.md, LEDGER.md, README.md and a new
  SPEC-AMENDMENTS.md. So the merged tree's code is the same as fix 1's, byte for byte. No
  lockfile, golden or migration was involved.

### Checks on the merged tree (local, Windows)

- Acme E2E lint (prettier check) and typecheck: pass.
- Client `pnpm run lint`, `typecheck` and `typecheck:emitted`: pass.
- `pnpm run api:check`, after rebuilding core-testing so the check reads the current d.ts: pass,
  no drift.
- `pnpm exec ng test core-testing`: 12 files, 83 tests, pass.
- The language pin ("a page that ends in the middle of its locale write", all three moments),
  chromium and chromium-ar `--repeat-each 5 --retries 0`: 30 of 30.
- The touched Acme specs, chromium and chromium-ar `--repeat-each 3 --retries 0 --workers 1
  --grep-invert "@quarantine|@nightly"` (so `@perf` cases ran): entity-language-switch,
  report-geometry, dashboard-geometry, device-zone, keyboard-errors, type-to-search, session,
  page-watch, view-toggle, shell-feedback and report-keyboard.
  - 306 tests: 279 passed, 21 skipped (in the specs themselves), 6 failed.
  - The passes include dashboard-geometry's header case, a declared `test.fail()`, which failed
    as expected 6 of 6.
  - The run took 1.3 h, about 15 s a test, against about 6 s a test for fix 1's run of the same
    specs. Another slot's Acme e2e was running on the machine meanwhile (its SQL container was up
    alongside this slot's).

### The six failures

Each one is a page's first load or re-render that did not finish inside its wait. None failed in a
path this batch changed: the release, the restore and the boot-fact polls had not run, or had
passed, when each one stopped.

| Case | Project | Where it stopped | Evidence |
| --- | --- | --- | --- |
| report-geometry "a language switch keeps the boxes…" | chromium | opening the report, before the switch: no `tm-report-host` in 15 s | main empty; the page loaded at 7.5 s and nothing came after |
| report-keyboard "the page exports and shares from Enter" | chromium | test timeout (60 s) | the home's `tm.entity.metadata-loaded` took 39.7 s, for a static file |
| report-geometry "the first load draws its skeleton…" | chromium-ar | opening the report: no skeleton in 15 s | the header drew; the report host never did |
| entity-language-switch "the customers grid re-renders…" | chromium-ar | `settleSearch`, before the switch: results busy 15 s | the grid stayed `aria-busy` |
| entity-language-switch "a customer's details title re-renders…" | chromium-ar | the same `settleSearch`, the next test | the same |
| shell-feedback "the overlays, the dialogs…" `@perf` | chromium-ar | `warmUp`: "the service worker cached its shell group" missed 60 s | that poll is unchanged by this batch |

Reruns:
- The six cases, chromium and chromium-ar ×3: 35 of 36 passed.
  - The one failure: entity-language-switch "the customers grid re-renders…", chromium-ar. The
    switch's re-render had not set `lang="en"` within 15 s; the banner and main were empty
    mid-re-render.
- Those two entity-language-switch cases, chromium and chromium-ar ×5: 20 of 20 passed.

Candidate fix rows:
1. On a loaded Windows host, Acme e2e first loads and re-renders sometimes stall past their 15 s
   and 60 s waits: the service worker's shell cache, a static metadata file (39.7 s), a search's
   first results, a report host, the language re-render. 7 stalls in 342 runs here, while
   another slot's e2e ran. Whether the cause is host contention alone or the app's handling of a
   slow first load is open.
2. On this Windows machine the Acme e2e host leaves its SQL Server container running when a run
   ends (twice here). Only the next run's stale sweep removes it, and meanwhile it holds memory.

### Housekeeping

- No database was dropped.
- Two of this slot's own leftover SQL containers (label `tellma-e2e=pc4`, their runs finished)
  were removed with `docker rm -f`: `tellma-e2e-acme-64462` and `tellma-e2e-acme-57541`. The
  other slot's container was left alone.
