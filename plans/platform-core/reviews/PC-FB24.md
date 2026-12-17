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
- Measured locally: see "Pivot scroll measurement" below. The ~50 ms is mostly the harness's own
  floor (about 47 ms with a wheel), and the scroll's own work is about 10 ms.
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
- **`tmBootFacts` semantics**: it now answers `null`s while a navigation replaces the document
  instead of throwing. A caller that wanted the throw would now poll until its timeout. No caller
  relies on it: every caller polls.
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

1. **The pivot scroll budget, for Ahmad.** Replace the wheel-to-second-frame median bound with
   what the specs state: no long task over 50 ms while the large cube scrolls (spec 0004 §16, spec
   0023's tiles row).
   - Collect `longtask` entries with a `PerformanceObserver` over the same 60 wheel steps and
     expect none over 50 ms.
   - If a per-step time is still wanted, measure it against the same page's wheel-without-scroll
     floor and bound the difference by one frame (16.7 ms) at the median, with a CI multiplier per
     PLAN §6.
   - Locally the difference is about 10 ms.
   - The test stays quarantined until then.
2. **acme-e2e-quarantine's continue-on-error**: the triage's premise was wrong, so no change. The
   job already has it, as client-e2e-quarantine does. A red quarantine job on flaky-only results is
   its own honest conclusion and does not decide the run. If the LEDGER row still lists this
   sub-item, it can be closed as "already so".

### Pivot scroll measurement

Measured on this Windows machine:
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
- So the ~50 ms the runner measured is mostly the harness, not the scroll. The median bound of 50
  leaves about 3 ms of margin over the floor, and the test failed 10 of 10 here on the median.
- The bound has no margin. It is not that the scroll costs 50 ms.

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
