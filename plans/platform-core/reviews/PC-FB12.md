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
  - Each probe now carries an id (`leader.probe.id`; a `Math.random()` number in the first
    commit, a `crypto.randomUUID()` string since fix1, R1-2).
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

## Review 1

Reviewed commit fb859756 by reading the diff, the touched unit and e2e specs, spec 0025 §6.2, §7.2-§7.4
and §8.7, the LEDGER rows of the five items, the Flaky table, D-011, D-481 and D-517. Nothing was
built or run (D-424); where a claim needs a run, the finding says so.

Judged and accepted without a finding:

- PC-F116 (no change): the failure's 30 -> 38 -> 30 px is exactly the sm-to-md step, 75877b48 is an
  ancestor of 2f46dcd1 (so the failing run predates the fix), and 2f46dcd1's `tm-pager.css` rule
  plus its sm/md/lg unit test cover the one-frame unsized select. The product fix is the right
  place (D-011). See R1-5 for the second Flaky row tied to this item.
- PC-F156 wire and mixed builds: both fields are optional, the bus validates only `v` and `type`
  (`tm-tab-bus.ts` `#channel`), so an older tab ignores them; an older follower counts the new
  leader's `answers: null` report as before, and a new follower counts an older leader's report
  (no field) as before. `Math.random()` is unique enough among one user's tabs. The two fields
  extend 0025 §6.2 and change §7.3 step 2's wording; `docs/` cannot be edited (PLAN.md §7.1 item 5),
  so Deviation 1 is the right record. ARCHITECTURE.md has no bus catalogue.
- PC-F143 `rendered(page)`: the stale read is a test race, not a product bug. Enter and the bulk
  write act on the highlight signal (the write carried the true row), and the rendered DOM catches
  up on the scheduler's next timeout or frame; a frame's lag after a key is normal rendering.
  `toHaveCount(1)` after the helper also waits out a virtualized window that has not yet rendered
  the new row (count 0), so the helper only has to rule out the pre-render row, which it does.
- PC-F143 Alt+ArrowDown: keeping the quarantine under PC-F141 (parked, D-481) fits D-517's drop rule.
- PC-F155 clock move: starting `shown` and `returned` before `bringToFront` only widens each
  window by the bring-to-front time. Every check on those windows (`every(... === leader)`, the
  5 s first-sync bound at :136) gets stricter, not looser, and the previous phase is the all-hidden
  one whose emptiness :127 has just asserted. It hides no product timing bug.
- PC-F158 drop: not reproduced across the named candidates, and the next step is a CI-side probe;
  D-517 allows the drop, and the quarantines stay.

### Findings

**R1-1 (major) The new answer rule lets a follower steal from a healthy leader that has just been
granted the lock.** `client/projects/core/tellma-core/leader/src/tm-leader-election.ts:495`, with
`tm-leadership.ts:203` (the constructor's `#post()`, now `answers: null`).
- Before this change, a new leader's first report counted as the answer to any pending probe. Now
  it does not, and a probe that the new leader never answered stays unanswered.
- Failure scenario: tab C is granted the lock (A closed, or C is the first of several tabs restored
  at once), but its main thread is busy, so C's lock callback task has not run yet when B's
  `leader.probe` task reaches it. C, still a follower, ignores the probe (`term.leadership?.probe`
  is a no-op). B's `locks.query()` already reports C as the holder, so `probe.holder === C`. C's
  `#granted` then posts `hub.status { answers: null }`, which B mirrors but does not count. After
  5 s, B (visible) finds `!probe.answered`, the jitter passes, the holder is still C, and B steals
  with `stolen-hung` from a leader that is not hung. C's connection is torn down and it requeues.
  This breaks §7.3's "steals only from a leader that is hung", and old code did not do it.
- The window needs the probe to reach C before C's own grant callback. That is narrow for a
  close-and-switch, but wider for tabs booting together, where both tasks queue behind boot work.
- Suggested fix: when the hung timer fires and a report arrived after the probe was posted (any
  `hub.status`, prompted or not), probe once more instead of stealing, as `#candidate` already does
  for a changed holder. A hung leader still loses the lock 5 s later, so PC-F156 stays fixed (its
  e2e has a 20 s budget; this needs to be confirmed by running it). Alternatively, let a tab that
  wins the lock echo the probes it heard as a follower in the last 5 s. Add a unit test: the new
  leader's unprompted first report arrives after b's probe, with the holder unchanged, and b must
  not steal.

**R1-2 (minor) The suite cannot tell one probe's id from another's, so "only this probe's answer
counts" is untested.** `tm-leader-election.spec.ts:68` mocks `Math.random` to return 0 for every
test (0.99 in one), and `tm-leader-election.ts:356` draws the probe id from `Math.random()`.
- Every probe in the suite therefore has the same id. The two new tests send only `answers: null`
  and `undefined`. A mutation that counts any numeric `answers` (`message.answers !== null`)
  passes the whole suite.
- Untested failure scenario: the PC-F156 race with a numbered report, for example the leader's
  answer to b's previous probe, or to another follower's probe, posted before b's new probe and
  delivered after it, would count as b's answer if the id match broke.
- Suggested fix: take the id from a source the jitter mock does not drive (for example one
  `Math.random()` per tab plus a per-tab counter, or an injectable id source), and add a test in
  which a report answering another id arrives after b's probe and b still steals after 5 s.

**R1-3 (minor) The un-quarantined Space flow cleans up the customer it read, not the one the
write changed, so a remaining stale read leaves a shared seed customer inactive.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/keyboard-only.spec.ts:229-233`, `:266`,
`:271`, with the afterEach at `:196-208`.
- `bulkId` is the id read from the highlighted row. In the CI failures that read was one row behind
  (ar: read 1031, the write carried 1032). The `ids: [id]` check then fails after the deactivate
  has already run, and the afterEach reactivates 1031, not 1032. Customer 1032 stays inactive for
  every later test on tenant 2.
- This predates the change, but lifting the quarantine moves the flow into the PR tier. If
  `rendered(page)` is ever not enough (the review notes' own open risk: a render later than one
  frame), the failure now pollutes shared data as well as failing.
- Suggested fix: set `bulkId` from the write itself (`response.request().postDataJSON().ids`)
  before any assertion. Optionally, replace the timing wait with a web-first check of the
  intended row, since each flow knows its press count. For example, `BULK_ROW` is the row the flow
  means: assert that row is the highlighted one (by `aria-rowindex` or `gridRows(page).nth(...)`)
  before reading its key. Playwright then polls for it, with no reliance on the scheduler.

**R1-4 (minor) PC-F155's open Windows shape, and the matching hidden-leader-soak failure, are left
failing in the nightly, unquarantined and partly untracked.**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/multi-tab-polling.spec.ts:112-113` and
`:123-124` (the `:110` shape); `hidden-leader-soak.spec.ts:71`.
- The review notes record that the `:110` shape fails on the Windows nightly, often on both
  attempts, and that hidden-leader-soak:71 fails the same way in 4 of 11 nightlies. Neither is
  quarantined. The notes say "the test stays @nightly, unquarantined".
- D-011 and D-517 say that a flaky test is root-caused or quarantined and tracked in Flaky. The
  LEDGER row offered "scope the test with a reason". The Windows nightly therefore stays red each
  night for known causes, which hides new failures in the same job. hidden-leader-soak:71 has no
  LEDGER fix row or Flaky row, and the deviations list does not name it as a new item.
- Suggested fix: tag both flows `@quarantine` with a comment naming the Windows real-tabs window
  question, or skip them on Windows with that reason. List hidden-leader-soak:71 under Deviations
  as an untracked failure, so the orchestrator adds a Flaky row and folds it into PC-F155's
  remaining item. The `Browser.getWindowForTarget` assertion the notes propose would make the next
  failure name its cause, and it is cheap to add now.

**R1-5 (minor) The second Flaky row tied to PC-F116 is not addressed.** LEDGER Flaky table, the
row "layout-shift ... (chromium, local): cold load missed the 5 s heading wait under
holdSelectChunks' route.fetch proxy and local load ... PC-F116 (same test; investigate together)".
- The review notes close PC-F116 on the CI shift alone. This second shape is a different symptom
  (a 5 s heading wait missed under the chunk-holding proxy, not a shift), and nothing in the notes
  says whether it recurred in the 10 local runs or what caused it.
- Suggested fix: say in the review file whether that shape was seen and what explains it (for
  example local load on the PC-131 run). If it is unexplained, keep it as an open Flaky row under a
  new item, rather than letting it close with PC-F116.

### Responses

All five findings are addressed in the commit `PC-FB12: fix1`.

- **R1-1 (fixed).** `TmProbe.answered` now has three states: `undefined` while no `hub.status`
  has arrived since the probe, `false` once one arrived that was not the answer, and `true` once
  the answer arrived. When the hung timer fires and the probe heard a report but no answer, the
  follower probes once more instead of stealing (`tm-leader-election.ts`,
  the hung timer in `#probe`). A tab granted the lock after the probe reached it answers the
  second probe, so it keeps the lead. A hung leader posts nothing more, so it loses the lock 5 s
  later: the PC-F156 race now steals after about 10 s plus the jitter, inside the e2e's 20 s.
  - New unit test: "never steals from a leader granted the lock after the probe reached it, whose
    first report arrives after the probe". The leader misses b's probe, an unprompted
    `answers: null` report reaches b after it, b probes again at 5 s, and nobody steals in the
    next minute.
  - The two tests from the first commit now expect the second probe before the steal (10 s, not
    5 s).
  - Mutation check: with the re-probe disabled, the new test and the stale-report test fail
    (2 failed, 58 passed).
  - hung-leader on webkit and chromium passed 10 of 10 with the second probe (below).
- **R1-2 (fixed).** The probe id is now `crypto.randomUUID()`, which the suite's `Math.random`
  mock does not drive, so every probe in the suite has its own id. The fields are now strings
  (`leader.probe.id`, `hub.status.answers`; `core.api.md` approved again).
  - The tab bus already draws its own id with `crypto.randomUUID()`, so the app already needs the
    secure context the call takes.
  - A `Uint32Array` from `crypto.getRandomValues` took `./leader` to 4.13 KB, over its 4.1 ceiling.
    The UUID and an optional `TmProbe.holder` (no `holder: undefined` written at each probe) bring
    it to 4.10.
  - New unit test: "never takes the answer to another probe as the answer to its own". The
    leader's answer to b's first probe, carrying that probe's id, reaches b after b's next probe,
    and the leader has hung. b probes again, then steals.
  - Mutation check: counting any non-null `answers` fails it (1 failed, 59 passed).
  - `@tellma/core/leader` is 4.10 of 4.1 KB, with no headroom left for the next change.
- **R1-3 (fixed).** `keyboard-only.spec.ts`:
  - The Space flow's cleanup now reactivates the ids the write carried. `bulkIds` starts as the
    row read, so the cleanup runs even if the write never answers. It is replaced by the write
    request's `ids` as soon as the response arrives, before any assertion.
  - The flow now asserts the intended row with a polling check,
    `toHaveAttribute('aria-rowindex', String(BULK_ROW[lang] + 2))` (view index plus the header
    row and the 1-base), instead of the timing wait, before it reads the row's key and id.
  - The first keyboard-only flow and the type-to-search flow keep `rendered(page)`. Neither knows
    its resting row's index as directly: type-to-search's sits on the second page of results.
- **R1-4 (fixed: scoped off Windows).** multi-tab-polling and hidden-leader-soak now skip on
  Windows (`process.platform === 'win32'`), with a comment and a skip reason that name the open
  cause: on the Windows runner, real tabs do not always hide one another.
  - I chose this over `@quarantine` because the quarantine job runs on ubuntu alone. A
    quarantine would only take both flows off the Linux nightly, where they pass (multi-tab-
    polling's one Linux failure was the `:133` race fixed in the first commit), and it would
    gather no Windows evidence.
  - The `Browser.getWindowForTarget` check is not added. With the flows skipped on Windows, it
    would run only where the tabs already share a window. The follow-up item should add it when
    it lifts the skip, in a dispatched Windows run.
  - hidden-leader-soak:71 is listed under Deviations below as an untracked failure for a new
    Flaky row.
- **R1-5 (addressed; fixed for the cheap part).** The second Flaky row (chromium, local, PC-131
  impl run: the 5 s heading wait missed under `holdSelectChunks`) was not seen in this batch's
  runs: the pager flow passed 10 of 10 in the first commit, and the describe's three flows 30 of 30 in this one. Its cause
  is the load itself:
  - The describe blocks the service worker, so the page loads cold.
  - Every `*.js` file then passes through the hold's `route.fetch` proxy in the test process.
  - On a machine running other suites (the PC-131 run), the first frame can take more than the
    5 s Chromium default.
  - The held chunk carries only the select, which the heading does not need. A miss caused by the
    hold itself would fail every run, not one in a rerun.
  - The heading waits of the pager flow and the two view-toggle flows in the same describe now
    allow `COLD_LOAD_MS` (15 s), with a comment saying why. Nothing the flows judge (the
    stand-in's box and the shifts after the release) is loosened.
  - search-page.spec.ts:88 has the same cold-load shape under `holdSelectChunks` but no recorded
    failure, so it is left as it is.

#### Tests run locally in fix1

All on Windows, against the local e2e host serving this commit's Release build; e2e with
`--repeat-each 5 --retries 0`.

- Client `lint`, `typecheck`, `typecheck:emitted`: pass.
- `ng test core`, the leader and state suites (D-490 wrapper): 297 of 297. Mutation checks: the
  re-probe disabled fails 2; any non-null `answers` counted fails 1.
- `ng build core`, then `size:check`: OK, `@tellma/core/leader` 4.10 of 4.1.
- `api:check`: drift in `core.api.md`, the two fields now `string`; approved after reading the
  normalized diff.
- Acme Release build: initialJs 245.28, searchRoute 120.81, detailsRoute 92.52,
  corePrimaryFirstFrame 56.54; all within budget.
- E2E lint (prettier) and typecheck: pass for the changed files.
- hung-leader on webkit and chromium: 10 of 10.
- keyboard-only, every non-quarantined test, chromium and chromium-ar: 30 of 30.
- layout-shift "with the worker blocked" (pager and both view toggles), chromium and
  chromium-ar: 30 of 30.
- multi-tab-polling and hidden-leader-soak now skip on Windows, which the local run confirmed. To
  check multi-tab-polling itself, a scratch copy without the skip line ran on chromium: 5 of 5, in parallel (about 5.5 min each), deleted afterwards.

#### Deviations added in fix1

5. multi-tab-polling and hidden-leader-soak are skipped on Windows (R1-4).
   hidden-leader-soak.spec.ts:71 has no LEDGER row yet. The leader stays `visible` after the
   follower opens, on the Windows nightly in 4 of the 11 nightlies checked (47511857229 …
   49656533706). It is the same real-tabs window question as PC-F155's `:110` shape, and it needs
   a Flaky row.
6. A follower whose probe heard a report but no answer probes once more before it steals (R1-1),
   so a hung leader is replaced after up to two hung waits (about 10 s plus the jitter) instead of
   one. It extends the proposed spec 0025 §7.3 update in Deviation 1.
