# PC-FB12: Acme e2e stability: pager stand-in shift, keyboard-only flake, expression-editor flake, multi-tab polling, hung leader

## Implementer notes

PC-FB12 is a fix batch (D-517) of five items: PC-F116, PC-F143, PC-F158, PC-F155 and PC-F156.
None has a CHECKPOINTS.md entry; each is scoped by its LEDGER row, the Flaky table and the CI runs
they cite. All of the work is in one commit on `pc/PC-FB12`.

- PC-F116: root-caused; the product fix was already on platform-core. Verified, no change.
- PC-F143: fixed in the tests (a stale read) and two quarantines lifted. The third flow keeps its
  quarantine under a corrected reason.
- PC-F156: fixed in the product (the leader election).
- PC-F155: one of its two failure shapes fixed in the test (a race the run reproduced locally).
  The other, a Windows-runner-only one, stays open.
- PC-F158: dropped from the batch (D-517). It was not reproduced, so it has no root cause.
  Its three quarantines stay.

### What was built

**PC-F116: the pager's size select replaced its stand-in with a shift** (no change)

- CI 46040395983 (75877b48) records two shifts of 0.0000414 at about 871 ms. In each,
  `div.tm-page-header__end` went from 321x30 to 321x38 and back. The 8 px is exactly the gap
  between an sm field (30 px) and the default md step (38 px). The "4 px on each side" lead in the
  LEDGER row is that same 8 px split around the centred header end. It is not a focus ring.
- That is the size select's deferred block rendering at the default step for one frame, before
  its size class applied. PC-132's CI fix 2f46dcd1 (2026-12-01, after this failure) fixed it in
  the product (`tm-pager.css`: the pager's size cell hands the unsized select the pager's step).
  That fix has a unit test in `tm-pager.spec.ts`, at sm, md and lg. 2f46dcd1 is an ancestor of
  this branch, and 75877b48 predates it.
- The test does not miscount. The shift in the failure was real, and the pre-release count is
  taken after two animation frames, so a late observer entry is already in it. The test is
  unchanged.
- The page after PC-HT02 still hosts the select in the page header's end slot. The flow passed
  5 of 5 on chromium and 5 of 5 on chromium-ar (below).

**PC-F143: the highlighted row read one behind** (tests;
`support/search.ts`, `specs/keyboard-only.spec.ts`, `specs/type-to-search.spec.ts`)

- All three off-by-one failures are one test race. A flow pressed ArrowDown, then read the
  highlighted row's key or code at once. The page moves the highlight on the key but renders the
  move a frame later: zoneless Angular schedules the render on the first of a timeout and an
  animation frame. On a busy runner, the read's DevTools message can be served before that
  render. The read then sees the row before the last key's. The app itself is right, and the
  later checks see the true row:
  - keyboard-only (en): 31 presses reach #1030 (the recording below shows #1000…#1030), but the
    flow read #1029.
  - keyboard-only (ar): 33 presses reach #1032. The flow read 1031, and the write went out with
    1032.
  - type-to-search: three presses reach the third row of page 2, #1056 = C-057. The flow read
    C-056.
  - The later checks saw "the next row" each time: the row the app had highlighted all along.
- Proof:
  - A scratch spec delayed the page's zero timeouts and frames by 80 ms, standing in for a busy
    runner. A read right after four ArrowDowns returned the previous row 3 of 3 times
    (#1002 -> #1003, #1010 -> #1011, #1018 -> #1019).
  - With the new wait, it returned the right row 3 of 3 times.
  - A MutationObserver run of the real flows recorded the highlight passing through every row, up
    to the expected one.
- Fix: `rendered(page)` in `support/search.ts`. It awaits an animation frame, then a zero
  timeout, in the page. Both of the app's render callbacks were queued before it, so they run
  first. It runs after each run of keys whose resting row a flow reads next:
  - keyboard-only "a key on the page searches…" (not quarantined, but the same race: its Enter
    opens the true row while the flow had read the one before);
  - keyboard-only "Space selects the highlighted row…" (quarantine lifted);
  - type-to-search "an accidental key, undone…" (quarantine lifted).
- No assertion is weakened. The flows still compare the row they read with what the write
  carries and what the restore brings back.
- "Alt+ArrowDown opens a header's filter…" keeps `@quarantine`. Its one failure (PC-216 CI
  47270357148) is the boot stall: main and chunk-*.js ERR_ABORTED right after the first
  worker-answered document, so the app never booted and the flow's read never came. That is
  PC-F141, parked on Ahmad (D-481), and its quarantines stay. The comment now names that cause.
  The flow itself passed 220 of 220 in the nightly quarantine job across the 11 nightlies
  checked (47511857229 … 49656533706).

**PC-F156: a hung leader kept the lead on WebKit** (product;
`client/projects/core/tellma-core/leader/src/tm-leader-election.ts`, `tm-leadership.ts`,
`client/projects/core/tellma-core/src/state/bus/tm-bus-messages.ts`)

- Root cause: a follower counted any `hub.status` that arrived after its probe as the answer.
  This includes a report the leader posted before the probe. In the flow, the leader goes out of
  view, which posts a `hub.status`, and then it is muted (hung). The follower then comes into view
  and probes. If the leader's earlier report reaches the follower after the probe (BroadcastChannel
  gives no order between one page's posts and another page's DevTools calls, and WebKit routes
  both through other processes), the probe reads as answered.
  - The 5 s hung check then never fires.
  - The follower probes again only on its next visibility change, or every minute while the hub
    is not connected. The leader had reported "connected", so neither happens.
  - The leader keeps the lead for good: the "leader id unchanged for 20 s" of nightly 47336613525.
  - Users can hit this: a leader suspended just after it hides, and a follower shown in that
    moment.
- Fix:
  - Each probe now carries an id (`leader.probe.id`, a `Math.random()` number: it only has to
    differ from the other probes of the tenant's tabs, and a string id built from
    `crypto.getRandomValues` took `./leader` to 4.16 KB, over its 4.1 ceiling; the number keeps it
    at 4.08).
  - The leader echoes the id in its answer (`hub.status.answers`). Every other report it posts
    carries `answers: null`.
  - A follower counts as the answer only a report that echoes its probe's id. It still mirrors
    every report.
  - An older build's report has no `answers` field and still counts, so tabs of two builds
    behave as before.
- Unit tests (`tm-leader-election.spec.ts`):
  - "steals from a leader whose report from before the probe arrives after it, and then nothing":
    the leader hides, the follower shows and probes, then the leader is muted.
  - "takes an older build report as the answer to a probe, and never a report no probe asked
    for".
  - Both fail on the old rule and pass on the new. `tm-leadership.spec.ts` expects
    `answers: null` on an unprompted report.
- No quarantine was added. The LEDGER's "quarantine at once" was for while the cause was open,
  and the flow passes on WebKit with the fix (below).

**PC-F155: multi-tab polling on Windows** (test, `specs/multi-tab-polling.spec.ts`; partly fixed)

- The 11 nightlies checked show two shapes.
- Shape 1, `:133`: only one sync in the 90 s after the follower comes to the front. It appears in
  47511857229 (both attempts on Windows, and once on Linux), 47639265005, 47813519785, 49132692190
  and 49351077461. It reproduced locally on Windows on the first run. A recording of the bus and
  the syncs showed a test race:
  - The follower probes the moment it turns visible, and the hidden leader polls at once.
    Locally, the sync was at …728022.
  - The flow started its phase clock only after its visibility poll saw the change, at
    …728023, 1 ms later. `since(returned)` dropped the first poll.
  - The next poll came on time, 60 s later, leaving one where two were expected.
  - Fix: each phase's clock starts before its `bringToFront`. That applies to the follower's phase
    and to the leader's phase 1, which had the same order but enough slack to pass. The
    all-hidden phase keeps its clock after the hide: there the window must start once nothing is
    visible.
- Shape 2, `:110`: after `leader.bringToFront()` the follower still reports `visible`. It appears
  only on the Windows runner (47639265005 … 49132692190, often on both attempts).
  hidden-leader-soak.spec:71 fails on Windows in the same way (the leader stays visible after a
  second tab opens; 4 of the 11 nightlies).
  - In these failures the real tabs do not hide one another at all. That fits the second page
    opening in a window of its own rather than as a tab of the first.
  - Locally on Windows the tabs hide correctly, both in the full flow and in a scratch run of
    `launchRealTabs` with `bringToFront`.
  - Without a trace from the runner the cause is not established, so it stays open. A follow-up
    could check that the tabs share one window (`Browser.getWindowForTarget`), so the next failure
    names its cause, or open the second tab from the first (`window.open`, with the popup blocker
    off).
- The test stays `@nightly`, unquarantined, so it cannot block the PR tier.

**PC-F158: dropped from the batch** (D-517: not reproduced; needs a CI-side trace)

- The candidates the LEDGER row names were each tried locally. In none did the Filters popup or
  its editor leave.
  - The three flows ran on chromium-ar 18 of 18 times (expression-editor :88, path-picker-rtl :129
    and :209).
  - A scratch copy of the flow recorded the form's entries and exits, focus moves out of the
    popover, and the app's preference, locale and sync requests. It ran six times under 3x CPU
    throttling.
  - It also ran with the popup opened early (a warm second load), so that the leader's sync and
    the held `nav.recent` preference write (`users/me/preferences/set`, the unanswered request
    in every CI page watch) went out while the popup was open.
  - It also ran with a server-side change to the user's preferences while the popup was open,
    which reaches the page as a realtime "me" event and an event sync, as in the CI telemetry.
- The `ar` -> `ar-SA` locale change happens at boot, before the cold sync (it is first in every CI
  telemetry batch), so it comes before the popup opens.
- The next step is a CI-side probe: a page-watch line for each focus move out of a popover panel
  and each popover close, with its cause. That is harness work, larger than this batch.
- The quarantines (expression-editor :88, path-picker-rtl :129, :209) stay.

### Deviations

1. Spec 0025 §6.2's bus catalogue gains two optional fields: `leader.probe { id? }` and
   `hub.status { answers? }`. §7.3 step 2 now reads "no `hub.status` that answers the probe within
   5 s". This is a proposed spec update. The fields are additive, and a tab ignores fields it does
   not know, so older tabs are unaffected. ARCHITECTURE.md does not list the bus messages and is
   unchanged.
2. PC-F158 is dropped from the batch (D-517), as above.
3. PC-F155 is only partly fixed: the Windows-only `:110` visibility shape stays open, as above.
4. PC-F143's Alt+ArrowDown flow stays quarantined, re-attributed to the boot stall (PC-F141).

### Tests run locally

All on Windows, against the local Acme e2e host (SQL container) serving this branch's Release
build; e2e with `--retries 0`.

- Client: `pnpm run lint`, `typecheck`, `typecheck:emitted`: pass.
- `ng test core` (the D-490 port wrapper): 4829 passed, with 2 failures in suites this batch does
  not touch: tm-notification-settings "saves the whole set once…" and tm-report-studio "preselects
  the query's root…". Both passed when re-run on their own (85 of 85), so they were load timing
  during the full run. The leader and state suites passed 295 of 295 after the final change.
  Without the election fix, the two new election tests fail.
- Acme unit tests (the D-490 wrapper): 41 of 41.
- `api:check`: drift in `core.api.md` only. The normalized diff was the two optional fields
  (`TmHubStatusMessage.answers`, `TmLeaderProbeMessage.id`); approved after reading it.
- Client build, then `size:check`: OK. `@tellma/core/leader` 4.08 of 4.1.
- Acme Release build: initialJs 245.29 (warn 245.5), searchRoute 120.80 (121), detailsRoute 92.53
  (93), corePrimaryFirstFrame 56.53 (56.6). No budget raised.
- E2E lint (prettier) and typecheck: pass for the changed files. The untracked zz-* scratch specs
  of other runs fail prettier and are not part of the commit.
- E2E, each with `--repeat-each 5`:
  - keyboard-only and type-to-search, every non-quarantined test, chromium and chromium-ar:
    50 of 50, twice (before and after the final build).
  - type-to-search "an accidental key, undone…" on firefox and webkit: 10 of 10.
  - hung-leader on the final build: webkit 5 of 5, chromium 5 of 5, firefox 5 of 5. A first
    firefox run made while `api:approve` was running beside it failed 4 of 5 at the second tab's
    `page.goto` (no load event in 60 s, before any probe). Re-run alone, firefox passed 5 of 5.
  - layout-shift "the pager's size select…", chromium and chromium-ar: 10 of 10.
  - multi-tab-polling (chromium): failed 1 of 1 at `:133` before the fix (reproduced, with the
    recording above), then passed 5 of 5 with it (5.5 min each, in parallel).
- A local slip, with no CI effect: a run script started with no spec argument ran most of the
  Acme e2e suite against the local host for about two minutes (37 passed, 1 failed) before I
  stopped it. The script now refuses to run without a spec.

### Open risks

- `rendered(page)` relies on Angular's zoneless scheduler, which renders on the first of a zero
  timeout and an animation frame. A change to that scheduler (a microtask scheduler, say) would
  still be covered, since a microtask runs before the helper's frame. But a render pushed later
  than one frame would not be.
- PC-F156, mixed builds: a leader of this build answers an older follower's probe (no id) with
  `answers: null`, which that follower ignores, so it behaves as before. An older leader's
  reports carry no `answers` and still count as answers, so the old race stays for a follower
  that hears an older leader, until every tab has the new build.
- PC-F155 `:110` and hidden-leader-soak `:71` will keep failing on the Windows nightly until their
  cause is found.

### What reviewers should examine hardest

1. The probe-answer rule in `#received`: an older build's report (`answers` undefined) still
   counts, while `null` or another probe's id does not. Also check that a hidden follower's stale
   probe never counts a later answer (each `#probe` replaces `term.probe`).
2. Whether `rendered(page)` belongs after every key run that a read follows. Are there flows in
   other specs with the same "press, then read the highlight" shape (search-feedback was checked:
   it reads no value)?
3. The PC-F155 clock move: that starting the phase-1 and phase-3 clocks before `bringToFront`
   cannot let a sync from the previous phase count.
4. The PC-F158 drop and the PC-F143 Alt+ArrowDown re-attribution, against D-517 and D-481.
