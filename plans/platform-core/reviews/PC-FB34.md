# PC-FB34: The multi-tab polling test's visible-tab gap

## Implementer notes

PC-FB34 is a fix batch of one item under D-565: **PC-F268**. It has no CHECKPOINTS.md entry; the
LEDGER row, D-565 and the brief scope it. Base 4f2b7b2a.

### PC-F268: the leader's election added a second sync to every cold launch (product bug)

**What the test saw.** multi-tab-polling.spec.ts:89 failed on Linux chromium at line 126 with one
visible-tab gap each time: 57902 and 57515 ms (pc/PC-FB32 dispatch 50359290443, both attempts)
and 57790 ms (nightly 50463549089, first attempt). The failing attempt in 50463549089 took
**1.0 min** in all, sign-in included, against 5.2 min for the passing retry. So the two syncs
it measured were not two polls a minute apart (two polls after `shown` need over two minutes):
the first was a sync a couple of seconds into the flow, and the second the leader's first poll.

**What the product does (recorded locally).** A scratch copy of the flow recorded, in each tab,
every lock request and grant, every `fetch` to `/api/`, every bus message and every visibility
change, beside the test's own request events (three runs; the scratch file is deleted). Each run
shows the same sequence on the leader tab's cold entry, for example run 1 (seconds from the
flow's start):

| t (s) | what |
|---|---|
| 3.812 | the cold entry's refresh queues on the sync lock (granted 3.949) and stamps `sync.at` |
| 4.076 | the hub lock is granted: the tab is elected; `TmLeadership` sets `#polledAt` to now and, finding no stored sync (the cold one is still in flight), calls `refresh(t, ['tenant'], 'leader')`, which queues on the sync lock (4.078) |
| 4.265 | the cold sync's request; its answer is stored and the lock released at 4.840 |
| 4.897 | the election's refresh gets the lock. Its re-check ends a forced call only for a sync sent after the call (spec 0025 §5.3 step 3), and the cold sync was stamped a few ms before it, so it waits out the 2 s throttle |
| **6.074** | **a second `client/sync`**, 2.0 s after the election |
| 10.923 | the flow's `shown` (the follower opened and queued; the leader comes to the front) |
| 64.090 | the first poll: `#polledAt + 60 s`, timed from the election, 58.016 s after the second sync |
| 124.103, 184.109 | the next polls, 60012 and 60007 ms apart |

Runs 2 and 3: election 0.966 and 1.932 s, second sync 2.962 and 3.927 s, first poll 60.978 and
61.944 s, so 58.016 and 58.017 s after the second sync; `shown` came 1.57 and 4.50 s after it.

**Root cause.** PC-108's deviation 3 meant the election's revalidation to add no sync to a cold
launch ("a sync sent since the page last came back, such as a cold entry's, already did"), but it
tested only the stored `sync` document. On a cold launch the leader chunk loads after the first
render, which the shell draws in skeletons while the cold sync is still in flight, so the stored
stamp is absent at election, the leader calls `refresh`, and the refresher, which dates a forced
call at the call, syncs again once its throttle ends. A cold launch whose election lands while
its cold sync is in flight (all four local runs before the fix) paid that second `client/sync`,
2 s after the first, on every OS.

The test measured correctly: its floor caught a real extra sync. The poll interval itself is
exact: the leader times each poll from the instant it decides it (the previous poll's decision,
or the election for the first), never from a visibility change or a throttled clock, and never
fires early; the refresher can delay a poll's request by the sync lock's wait and at most the 2 s
throttle, and the next poll keeps its minute from the decision. Spec 0025 §8.7 says "at most once
per 60 s" and gives no tolerance. Locally the poll-to-poll gaps by request event were 59991 to
60015 ms. The 57.5-57.9 s gaps are the second sync (sent at the throttle's end, later on a loaded
runner) followed by the first poll. On CI the flow's `shown` must therefore have come before that
second sync (the follower opened and queued within about 2 s of the election; inferred from the
1.0 min attempt and the job log; the CI artifacts were not downloaded), so it fell into the
visible window.
Locally `shown` always came after it, so it stayed out and the test passed.

**The fix (product).**

- `TmCacheRefresher` (`client/projects/core/tellma-core/src/state/sync/tm-cache-refresher.ts`):
  `refresh` now runs through a private `#refresh(tenantId, docs, trigger, requested)`. A new
  internal `ɵrevalidate(tenantId, since)` dates the call at `since` instead of at the call, and
  skips when a sync sent since `since` is stored. Nothing else changes: the coalescing, the lock,
  the re-read, the throttle and the other triggers' tests are as before. The `ɵ` member stays off
  the API golden (api:check passes unchanged). *Changed in the integrate's CI fixes 1:* commit 1
  named it `ɵrefreshSince(tenantId, docs, trigger, since)` and left the stored-stamp check in the
  leader; see "Integrate CI fixes 1".
- `TmLeadership` (`client/projects/core/tellma-core/leader/src/tm-leadership.ts`): when the stored
  stamp does not show a sync since the page last came back (`seenSince`), the election's
  revalidation syncs `['tenant']` with the `leader` trigger, dated at `seenSince`; the stamp check
  now runs in `ɵrevalidate`, and the leader calls `ɵrevalidate(t, seenSince)`. It then queues behind a
  sync in flight on the sync lock, and its re-check, after that sync is stored, finds it sent
  since `seenSince` and ends. A warm launch, a return from the back-forward cache or a freeze, and
  a stamp ahead of the clock still revalidate, as before.

**Tests.**

- Refresher (`tm-cache-refresher.spec.ts`, "the sync lock"): "ends at the check a dated refresh
  that a sync in flight when it was called answered, sent after its date" (one sync), and "syncs
  a dated refresh once the throttle ends when the sync in flight was sent before its date" (two
  syncs, the second at +2 s). The first fails when the call is dated at the call, as `refresh`
  does (checked, then restored). Both now call `ɵrevalidate`.
- Leadership (`tm-leadership.spec.ts`): the election test now pins that the revalidation is dated
  at `performance.timeOrigin`, and the pagehide/freeze return test that it is dated at the return.
  `TmRecordingRefresher` (`tm-leader.testing.util.ts`) records `ɵrevalidate` calls with their
  `since`.
- E2E (`multi-tab-polling.spec.ts`): after the visible phase, the flow asserts that no sync the
  tabs completed ran with the `leader` trigger, and that the cold entry's did (`cold`), from the
  `tm.sync.completed` telemetry each tab sends (`recordSyncTriggers` and `syncTriggers` in
  `support/tabs.ts`, read in the page as `recordLeaderAcquired` reads its events). With realtime
  off and one election, a `leader` sync can only be the election's revalidation, so the second
  sync fails the test whether it lands before or after the phase's clock starts, and a sync a
  reported tag starts (a parallel flow moving a tenant-wide tag) is `header` and passes.
  *Corrected in fix1 (R1-1, R1-2):* commit 1 asserted instead that exactly one sync was sent
  before `shown`, and claimed it caught the second sync "wherever it lands". It did not: in CI's
  ordering `shown` precedes that sync, the count stays 1, and only the 58 s floor remains. The
  visible and follower phases' gaps are noted as annotations (`leader gaps`, `follower gaps`) on
  every run, so the next triage reads them from a passing report too. Against the product without
  the fix the flow fails at the new assertion (received `["cold", "leader", "poll"]`). The 58 s
  floor and the rest of the flow are unchanged; nothing was widened.

**PC-F155 (the Windows twin).** Not the same cause. PC-F155's two shapes were the follower phase's
1 ms clock race (`:133`, one sync where two were expected; fixed in PC-FB12) and real tabs not
hiding one another on the Windows runner (`:110`; PC-F224, fixed in PC-FB29 by opening tabs with
`window.open`). Neither is a short gap. The second sync did happen on Windows too, on every run,
but Windows' slower boot put `shown` after it, as locally, so it never entered the visible window;
the trigger assertion now covers both OSes and both orderings.

### Deviations

1. Spec 0025 §7.2 step 2 has the leader call `refresh(t, ['tenant'], 'leader')` on election, and
   §5.3 step 3 ends a forced call only for a sync sent after the call. The election's revalidation
   is instead dated at the page's last return (`seenSince`: its load, or its return from the
   back-forward cache or a freeze), through the internal `ɵrevalidate`, so a sync sent since then,
   one in flight at the election included, ends it. This completes PC-108's deviation 3 (no
   revalidation when the page already saw a sync), which had no row in the amendments register;
   §7.2 step 2 and §5.3 step 3 need the wording if it is accepted. `TmCacheRefresher`'s public
   contract (§5.3's sketch) is unchanged.

### Open risks

- The e2e trigger assertion reads telemetry: it needs telemetry on (the `cold` check fails the
  flow if no batch arrived, so it cannot pass vacuously) and the batches holding the launch's
  syncs sent by the end of the visible phase, over a minute after the election (a tab hands its
  queue over within 30 s of an item, and at once when hidden). A `leader` sync from another cause
  would need realtime on (the catch-up on connect) or a second election, neither of which this
  flow has.
- `@tellma/core/leader` measures 4188 B (4.09 KB) against its 4.1 KB (4198.4 B) ceiling, 10 B of
  headroom; see "Integrate CI fixes 1". The 4.10 KB first reported here was measured on a stale
  build.
- The test is `@nightly`, so CI's PR tier never runs it; landing needs a dispatch that runs it
  green (D-553).

### What reviewers should examine hardest

- Whether dating the revalidation at `seenSince` can skip a revalidation that is needed: a sync
  sent after the page came back but answered from older server state, or a failed sync (which
  stores no stamp, so the dated call still syncs).
- The refresher refactor: `#refresh` must behave exactly as the old `refresh` for every existing
  caller (`requested` is now an argument, computed by `refresh` at the call).
- The e2e trigger assertion's reliance on telemetry batches (see Open risks).

### Local checks

All on Windows 11 (no Linux runner was available locally), chromium, with
`TELLMA_E2E_SQL=container` and the Acme client built once per tree (`TELLMA_E2E_WEBROOT`).

- E2E, before the fix: the scratch recording (3 runs, `--repeat-each 3 --retries 0 --workers 1`)
  as above; then `multi-tab-polling.spec.ts` with the new count assertion against the old build:
  failed at the count, "Expected: 1, Received: 2" (commit 1's assertion, replaced in fix1).
- E2E, with the fix: `multi-tab-polling.spec.ts --repeat-each 5 --retries 0 --workers 1`: 5 of 5
  passed (5.2-5.3 min each). Gaps, leader in front / follower in front: 60003 / 60187,
  60013 / 59998, 60003 / 59992, 60016 / 60158, 60007 / 60193 ms. Each run's count was 1 (commit
  1's assertion). Fix1's runs are under Responses.
- E2E, the other multi-tab specs once (`--retries 0 --workers 1`): `multi-tab.spec.ts` (15),
  `hung-leader.spec.ts` (1) and `hidden-leader-soak.spec.ts` (1, 15.2 min): 17 of 17 passed.
- Unit: `ng test core` on the three touched spec files first (110 passed); then the whole `core`
  project: 4969 of 4970 passed, the one failure `tm-support-dialog.spec.ts` "fills the screen
  below sm" (width 350.84 against 351, under the full parallel run; the file alone passed 46 of
  46; not touched here, a candidate flake). The new refresher test fails with the dated call
  undated (checked, then restored).
- Acme unit tests (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client test`): 42 of 42.
- Client gates: `pnpm run lint`, `typecheck`, `typecheck:emitted`, `api:check` (unchanged
  goldens; the new member is `ɵ`), `size:check` ("bundle-size gate OK": `@tellma/core` 57.26 of
  57.5, `@tellma/core/leader` 4.10 of 4.1, `/details` 29.49 of 29.5, `/search` 31.92 of 32,
  `/report-studio` 12.48 of 12.5): all passed. *Corrected in the integrate's CI fixes 1:*
  `api:check` and `size:check` read the packages' `dist/`, which was last built on 2026-12-18,
  before this batch, so these two figures were the old code's; see "Integrate CI fixes 1".
- Acme Release build (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client run build`):
  0 errors, 0 warnings; initialJs 243.71 (warn 244; 243.68 before), corePrimaryFirstFrame 55.70
  (56; 55.68 before), searchRoute 120.91 (121), detailsRoute 92.63 (93).
- Acme E2E `run lint` and `run typecheck`: passed.
- No .NET source changed, so no dotnet build, format or test ran.

## Review 1

Reviewed commit 101073fc by reading only (D-424: no builds or tests run). Read: the diff; all of
`tm-leadership.ts`; `tm-cache-refresher.ts` `refresh`, `#refresh`, `#join`, `#run` and `#sync`;
the election's `seenSince` (`tm-leader-election.ts:151`, `:191`, `:332`); the touched unit specs;
`multi-tab-polling.spec.ts` and its helpers (`recordSyncs`, `openTab`, `warmUp`, `signInAs`);
spec 0025 §5.3, §7.1-§7.4 and §8.7; PC-108's deviation 3 and R1-4; the LEDGER rows PC-F268 and
PC-F155; D-011, D-553 and D-565; PLAN.md §6-§7; WATCHLIST 0025; the SPEC-AMENDMENTS register; and
the job log of nightly 50463549089 (`acme-e2e`). CI on pc/PC-FB34: the push run 50493733495 was
skipped, and nightly dispatch 50493824356 was still in progress at review time.

Judgments on the brief's questions (none of these is a finding):

- **Diagnosis.** The product cause is shown locally: the recording, and the count assertion
  failing at "Expected: 1, Received: 2" against the unfixed build. That the CI failures were this
  sync is inferred, but the evidence supports it well. The failing attempt took 1.0 min (job log
  line 2604). The flow waits for two syncs after `shown`, so two polls would need over two minutes.
  The earlier of the two measured syncs therefore came within seconds of `shown`, and the later
  one was the first poll (election + 60 s, from `#arm`'s `setTimeout`, which never fires early).
  For a 57.5-57.9 s gap, something had to send a sync 2.1-2.5 s after the election, and after
  `shown`. I found no other source:
  - realtime is off, so there is no `#catchUp`;
  - there is no membership boundary;
  - a header-started run queued behind the cold sync ends at the re-check once the tags are held;
  - the follower's warm launch does not sync.

  The 2 s throttle, plus a slower cold answer on a loaded runner, explains the narrow band of three
  sightings. The dispatch's new `leader gaps` annotation, or a trace, can confirm it. Agreed.
- **`seenSince` in every case.** Without the change, the leader already skips its revalidation
  when the store's sync stamp is in [`seenSince`, now] (PC-108 deviation 3 as amended). So dating
  the call at `seenSince` changes the outcome only for a sync sent in [`seenSince`, call) that was
  not yet stored at the call, which means one in flight.
  - A failed or aborted sync stores no stamp, so the dated call still syncs.
  - A sync from before a back-forward-cache restore or a freeze is stamped before `#returnedAt`,
    so it does not count (`pagehide` also aborts this tab's syncs).
  - A stamp ahead of the clock never counts (`#sentSince` requires `at <= now`).
  - With a stored sync older than `seenSince` and nothing in flight, the re-check finds no stamp
    after `since` and syncs, as §7.2 step 2 requires.
  - Handover and a hung leader's steal behave as before, except that another tab's in-flight sync
    sent since this page's load now counts. That is the same class of evidence the stored-stamp
    test already accepts.
  - A wall clock set back after the load makes `seenSince` later than now, and the call then
    syncs, which is conservative.
  - §8.7's polls and §8.4's catch-up keep `refresh`, dated at the call. No required sync is
    suppressed.
- **The seam.** It is right. Re-dating `refresh` by trigger would also re-date `#catchUp`'s
  `'leader'` call (`tm-leadership.ts:475`), which must count only syncs after the reconnect. The
  leadership cannot see another tab's in-flight sync, and the sync lock already orders the dated
  call behind it. `ɵrefreshSince` has TSDoc. The goldens strip `ɵ` members (`api/core.api.md:441`
  lists none, as for `ɵcacheChanged` and `ɵwriting`). Both new refresher tests would fail if the
  call were dated at the call. The `#refresh` refactor preserves `refresh` exactly: `requested` is
  still `#now()` in the same synchronous tick.
- **PC-F155.** Agreed that it has a different cause. Its shapes were the 1 ms follower-phase race
  and the Windows tabs that did not hide (PC-F224), and neither is a short gap. That row is done.
- **Size.** `@tellma/core/leader` read 4.10 of 4.1 before this batch (the PC-FB33 snapshot), and
  the call site adds a few bytes. The implementer's size:check passed. I did not re-measure, and
  the integrate CI's size gate settles it. There is no headroom left: the next change to `/leader`
  needs a ceiling decision.
- **Deviation.** It is real and minimal. §5.3 step 3 dates a forced trigger at the call. §7.2 step
  2 calls `refresh` unconditionally, and PC-108 deviation 3 already departs from that, with no
  register row: SPEC-AMENDMENTS.md has no 0025 §7.2 row. Wording for the register: in §7.2 step
  2, "calls `refresh(t, ['tenant'], 'leader')` unless the stored `sync.at` lies in [`seenSince`,
  now], where `seenSince` is the page's load or its last return from the back-forward cache or a
  freeze; the call counts any sync sent after `seenSince`, one in flight included, as its own". In
  §5.3 step 3, add the exception "the election's revalidation is dated at `seenSince`, not at the
  call".
- **Candidate flake for the ledger.** `tm-support-dialog.spec.ts:933` "fills the screen below sm"
  measured a width of 350.84 against `>= 351` (`390 * 0.9`) once, during the full parallel
  `ng test core`. The file passed 46 of 46 alone. It is untouched here. The cause is not
  investigated; one possibility is that the box is read before the dialog's layout settles under
  load.
- **AGENTS.md and PLAN §7.1 item 5.** Every new declaration has TSDoc. No PC ids, `plans/` paths
  or spec references appear in TSDoc, test names or messages. The only spec citation is in an
  inline comment in the e2e spec, which is allowed. Nothing is OS-specific.

### Findings

0 blocking, 0 major, 3 minor.

**R1-1 (minor): the new count assertion misses the extra sync in the ordering CI hit, and the
review file says it catches it "wherever it lands".**
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/multi-tab-polling.spec.ts:137-140`;
`plans/platform-core/reviews/PC-FB34.md:84-88`.
- **The gap.** The assertion counts only the syncs sent before `shown`. In the CI failures, `shown`
  came before the election's extra sync, so the count is 1 with the bug present. Only the 58 s
  floor at `:131` then catches it, and only while the gap stays under 58 s. Locally the gap was
  58.016 s.
- **Failure scenario.** A regression re-adds the election's sync, for example by a caller going
  back to `refresh`, or by `#refresh` losing `requested`. On a fast runner, `shown` precedes that
  sync and the gap comes out at 58.0-58.1 s. The nightly then passes with the bug present. The
  unit tests in `tm-leadership.spec.ts:85`, `:116` and `tm-cache-refresher.spec.ts` would still
  catch most such regressions, so this is a hole in the e2e guard only.
- **Fix, either of two.**
  - Assert the product rule independently of `shown`: no sync completed with the trigger `leader`
    before the visible phase. The trigger is read from the `tm.sync.completed` telemetry the page
    sends, as `pins.spec.ts:243-249` and `:291-299` do. A needless run emits none, and the cold
    sync is `cold`.
  - Or assert that the cold sync is the only sync within `POLL_MS - 2_000` of the first one:
    `syncs.filter((s) => s.at < syncs[0]!.at + POLL_MS - 2_000)` has length 1. This holds with
    the fix, because the first poll is at least 60 s after the election and the cold sync's request is
    seen within a moment of the election, before or after it.

  Then correct the review file's claim.

**R1-2 (minor): an exact count is exposed to legitimate syncs that the rest of the flow tolerates,
and it ran only with `--workers 1`.**
`multi-tab-polling.spec.ts:137-140`; the open risk at `PC-FB34.md:113-116`.
- **The exposure.** Before `shown`, the leader's cold-launch reads and leader-document reads, and
  the follower's warm launch, all carry response tags. On CI the nightly runs with Playwright's
  default worker count (`playwright.config.ts:67`) and `fullyParallel`. A concurrent flow that
  moves a tenant-wide tag of tenant 1 (`settings`, or the `entities` composite) in those seconds
  makes `observe` start a real `header` sync. The count is then 2 and the test fails, and under
  D-011 that fails the job.
- **Why it matters.** The flow was written to tolerate such syncs: `onePollApart` checks every
  pair, "whatever other sync comes between them". The principal choice at `:111-112` only shields
  `preferences`. The local runs, all `--workers 1`, cannot show this risk, and whether it occurs
  can only be settled by nightly runs.
- **Fix.** R1-1's telemetry option fixes both findings: count `leader`-triggered completions, not
  all syncs. If the count stays, record in the review file that a header sync from a parallel flow
  fails it, so triage can tell that case apart from a regression.

**R1-3 (minor): the local list leaves out the e2e specs and client gates that cover the changed
refresher path.**
The commit message's Tests line; `PC-FB34.md:132-159`.
- **What is missing.** PLAN §7.1 item 4 asks for the Chromium e2e specs that cover the touched
  code, and for the touched package's `lint:test` and `docs:build`. `TmCacheRefresher.refresh`
  was refactored, and the election revalidation runs on every launch. But only the four
  multi-tab specs ran. `refresher.spec.ts`, which asserts the launch's sync and its abort, and
  `pins.spec.ts`, which counts syncs after a launch with `refresherSettled`, cover this code and
  were not run. `lint:test` and `docs:build` are not listed either. The new TSDoc's
  `{@link TmCacheRefresher.refresh}` is the kind of link that `docs:build` resolves.
- **Failure scenario.** A launch-path change in sync count or timing that these specs pin first
  shows up in the integrate CI. Each red CI costs a 45-60 min round (D-552).
- **Fix.** Run `refresher.spec.ts` and `pins.spec.ts` (chromium, `--retries 0`), `lint:test` and
  `docs:build` in fix1, and list them. Or state in the review file that the integrate CI's PR
  tier is relied on for them.

### Responses

- **R1-1:** fixed in fix1. `multi-tab-polling.spec.ts` no longer counts the syncs before `shown`.
  It reads each tab's `tm.sync.completed` telemetry through the new `recordSyncTriggers` and
  `syncTriggers` (`support/tabs.ts`), recorded in the page as `recordLeaderAcquired` records its
  events. At the end of the visible phase it asserts `cold` is among the triggers (so it cannot
  pass with no telemetry) and `leader` is not. With realtime off and one election, the only
  `leader` sync is the election's revalidation, so the assertion holds whether `shown` falls
  before or after that sync. I corrected the "wherever it lands" claim in the Tests bullet, the
  PC-F155 paragraph, Open risks and Local checks. Against the product without the fix (the
  election's call temporarily put back to `refresh`, the Acme client rebuilt), the flow failed at
  the new assertion: `Expected value: not "leader"`, `Received array: ["cold", "leader", "poll"]`.
  The change was then restored and the client rebuilt.
- **R1-2:** fixed in fix1 by the same assertion. A `header` sync from a parallel flow moving a
  tenant-wide tag names its own trigger and passes. The poll pairs still tolerate it, as before.
- **R1-3:** fixed in fix1. These ran on the fixed build (Windows 11, chromium,
  `TELLMA_E2E_SQL=container`, `TELLMA_E2E_WEBROOT`):
  - `refresher.spec.ts` and `pins.spec.ts` (`--retries 0 --workers 1`): 7 of 7 passed.
  - `multi-tab-polling.spec.ts --repeat-each 3 --retries 0 --workers 1`: 3 of 3 passed. Gaps,
    leader in front / follower in front: 60010 / 60002, 60001 / 60002, 60001 / 59997 ms.
  - In `client`: `pnpm run lint:test` passed (54 files, 618 tests), and `pnpm run docs:build`
    passed (96 components).
  - Acme E2E `lint` and `typecheck` passed.
  - The Acme client Release build: 0 errors, 0 warnings. `initialJs` 243.70 KB (warn 244), and
    `corePrimaryFirstFrame` 55.70 KB (limit 56).

  Fix1 touches no product code and adds no deviation.

## Integrate CI fixes 1

CI run 50500846557 on the integrate commit ad9948e4 failed `client` and `client-windows` at the
bundle-size gate: `@tellma/core/leader` read 4.11 against its 4.1 ceiling.

**Why the local checks passed.** `size:check` (and `api:check`) measure the packages' `dist/`,
which CI rebuilds (`pnpm run build`) just before them. The slot's `client/dist/core` was last
built on 2026-12-18, before this batch, and holds no `ɵrefreshSince`. So every local `size:check`
in this batch measured the old code. The two sides used the same build inputs, line endings and
rounding. After a fresh `pnpm run build`, the same gate here reads 4.11 "OVER BUDGET", as on CI.

| | gzip bytes | KB, unrounded | reads as |
|---|---|---|---|
| Ceiling | 4198.4 | 4.1 | |
| Before this batch (reconstructed from the measured bundle, with the old call put back) | 4194 | 4.0957 | 4.10 |
| ad9948e4 (fresh local build; CI read the same) | 4207 | 4.1084 | 4.11 |
| This fix | 4188 | 4.0898 | 4.09 |

`ɵrefreshSince(this.#t, ['tenant'], 'leader', seenSince)` minifies to a `\u0275`-escaped name and
a fourth argument: 13 bytes more than the old `refresh` call, against 4 bytes of headroom.

**The fix.** The stored-stamp check moves from the leader into the refresher, which is in `.` and
has room. `TmCacheRefresher.ɵrevalidate(tenantId, since)` replaces `ɵrefreshSince`:
- It skips when a sync sent at or after `since`, stamped no later than now, is stored. This is the
  check the leader made, with the same bounds, and it still takes no lock.
- Otherwise it runs the `leader` refresh of `['tenant']`, dated at `since`, as before.
- The leader's constructor only calls `ɵrevalidate(t, seenSince)`. Its behaviour is unchanged.

Its tests moved with it:
- From `tm-leadership.spec.ts` to `tm-cache-refresher.spec.ts`, under "the election's
  revalidation":
  - the cold-entry case: no sync, and no lock taken;
  - a stamp exactly at `since`;
  - the warm launch: a sync with the `leader` trigger;
  - a stamp ahead of the clock.
- The two dated tests now call `ɵrevalidate`.
- The leader's tests now pin the call and its `since`, at the page's start and at a return.
- The lock and boundary tests fail with the check removed (checked, then restored).

Measured after the change:
- `@tellma/core/leader`: 4188 B, 10 B under the ceiling.
- `@tellma/core`: 57.31 of 57.5 (57.28 at ad9948e4 on a fresh build).

**Checks** (Windows 11, after `pnpm run build`):
- `size:check`: "bundle-size gate OK".
- `lint`, `typecheck` and `api:check` (goldens unchanged) passed; `docs:build` passed.
- The touched unit suites (refresher, leadership, election): 112 of 112.
- Acme Release build: 0 errors, 0 warnings.

  | Budget | Measured | Limit |
  |---|---|---|
  | `initialJs` | 243.73 | 244 (warn) |
  | `corePrimaryFirstFrame` | 55.72 | 56 |
  | `searchRoute` | 120.89 | 121 |
  | `detailsRoute` | 92.61 | 93 |
- E2E (chromium, `--retries 0 --workers 1`, container SQL, the client just built):
  `multi-tab-polling.spec.ts` and `refresher.spec.ts`, 2 of 2 passed. Gaps: leader in front 60008 ms,
  follower in front 59996 ms.

## Review CI fixes 1

Reviewed commit 3cdc81fb by reading only (D-424: no builds or tests run). Read: the commit's diff
and the previous shape (`git diff 4f2b7b2a..ad9948e4 -- client/`, which covers 101073fc and fix1);
`TmCacheRefresher` `ɵrevalidate`, `refresh`, `#refresh`, `#partitionOf`, `#read`, `#syncDoc`,
`#syncAt`, `#sentSince`, `#join` and `#run`'s re-check and throttle; the `TmLeadership`
constructor; `TmLeaderElection.#granted` (`tm-leader-election.ts:326-336`, where `seenSince` and
`term.partition` come from); `TmRecordingRefresher`; the refresher spec's `setUp`; every
`refreshes`/`triggers` expectation in the leader specs; the golden `client/api/core.api.md:441-449`
against the raw report `client/.artifacts/api/core.api.md:457`; and the size tables of CI
50500846557 (`client-windows`). CI 50509024173 on 3cdc81fb was in progress at review time, and
nightly dispatch 50509089169 queued.

Judgments on the brief's questions (none of these is a finding):

- **Equivalence with R1's shape.** The old leader skipped when `seenSince <= syncedAt <= now`;
  `ɵrevalidate` skips when `at >= since && at <= #now()`. Same bounds, same untracked mirror read
  (both inject `TmClientStore`; `#read` wraps `untracked`), same `TM_NOW` clock, read a few
  statements later. Otherwise it calls `#refresh(t, ['tenant'], 'leader', since)`, exactly what
  `ɵrefreshSince(t, ['tenant'], 'leader', seenSince)` did. It is synchronous up to `#join`, so its
  order against the leader-document reads that follow is unchanged. Case by case:
  - Cold launch, sync in flight: the stored stamp is older (or absent), so it queues on the lock
    and ends at the re-check once the cold sync is stored, as in R1.
  - Stored sync older than `since`, nothing in flight: pre-check fails, re-check
    (`#sentSince(since)`) fails, so it syncs (§7.2 step 2).
  - Stamp ahead of the clock: `at <= now` fails, so it syncs, after at most the 2 s throttle.
  - Stamp exactly at `since`: skipped up front (inclusive), as the leader's `syncedAt < seenSince`
    test did. The in-lock re-check stays strict (`since < at`), also as in R1; the asymmetry is
    inherited and immaterial (`performance.timeOrigin` is fractional, a sync stamp is not).
  - Failed or aborted sync: stores no stamp, so the older stamp fails the pre-check and it syncs.
  - Back-forward cache or freeze: a new leadership gets `seenSince = #returnedAt`, so the page's
    earlier sync fails the pre-check.
  - Handover and a hung leader's steal: unchanged, since only where the check runs moved.
  - Wall clock set back after the load (`since > now`): the pre-check cannot hold, so it syncs,
    as before.
  - No user or a destroyed app: `#partitionOf` is `null`, `at` is `-Infinity`, and `#refresh`
    returns at its own `null` check; the old path reached the same `null` check.
  The partition differs only in its source: `{ sub: profile.sub, tenantId }` instead of
  `term.partition`. A user change ends the term, and the refresh path already used
  `#partitionOf`, so the check now reads the partition the sync would write, which is if
  anything more consistent.
- **Other callers.** `ɵrevalidate` has one caller (`tm-leadership.ts:214`); `refresh` and
  `#refresh` are untouched by this commit. The skip path takes no lock and emits no telemetry,
  as the leader's skip did. `#catchUp`'s `refresh(t, ['tenant'], 'leader')` keeps its call-time
  date. No lock-taking or ordering changes for anyone else.
- **API and docs.** `ɵrevalidate` has TSDoc, accurate on both checks and on never rejecting (a
  non-`cold` trigger gets `run.done.catch`). The raw report lists it, and the golden strips it
  with the other `ɵ` members, so the goldens are unchanged. No PC ids, `plans/` paths or spec
  references in TSDoc, test names or messages; the leader's `§7.2` citations are inline
  comments. `TmRecordingRefresher.ɵrevalidate` has TSDoc. `untracked` and `ɵTmSyncDoc` are still
  used elsewhere in `tm-leadership.ts`, so no import is left dangling.
- **Tests.** Real. "adds no sync and takes no lock" fails without the pre-check through the
  `locks.run` spy: the re-check alone would also send no sync, so the spy carries it. The
  `exactly when` case fails if the bound became strict. The ahead-of-clock case fails without
  `at <= now` (zero syncs). The warm-launch case pins the docs and trigger rather than the check,
  as the review file says. The leader's tests now pin the call and its `since` (`performance.timeOrigin`,
  then the return), which is the whole of the leader's remaining contract. No leader spec
  depended on the fake refresher skipping. The only cross-seam guard of the skip is the nightly
  e2e trigger assertion, as before this commit.
- **Size.** Genuine. The leader loses the store read, the comparison and the four-argument
  `\u0275`-escaped call, and gains a two-argument one. `@tellma/core` moves 57.28 (CI 50500846557's
  figure, which corroborates the local fresh-build baseline) to 57.31 of 57.5, and Acme
  `initialJs` 243.70 to 243.73 against its 244 warning, `corePrimaryFirstFrame` 55.72 of 56. Those
  margins hold. The local `client/dist` (built 07:30) contains `ɵrevalidate` and no
  `ɵrefreshSince`, so this time the measurement read the new code. `/leader` keeps 10 B of
  headroom: R1's note stands, and the next change there needs a ceiling decision.
- **Local checks.** Adequate for a behaviour-neutral move: the touched unit suites, the client
  gates, the Acme Release build, and both e2e specs that cover the path. `pins.spec.ts` was not
  rerun; nothing in its path changed behaviour, and the PR tier runs it.

### Findings

0 blocking, 0 major, 1 minor.

**RC-1 (minor): a spliced line in the implementer notes.**
`plans/platform-core/reviews/PC-FB34.md:64-67`. The "Changed in the integrate's CI fixes 1" note
was inserted mid-paragraph: line 65 runs 175 characters and joins "see "Integrate CI fixes 1"" to
"Nothing else changes: …" with no break. The bullet's opening sentence also says only that
`ɵrevalidate` "dates the call at `since`", while it now also makes the stored-stamp skip (the
next bullet says so). Fix: rewrap the bullet and add "and skips when a sync sent since `since` is
stored" to its first sentence. Cosmetic; it does not hold the integrate.

## Integrate CI fixes 2

CI run 50509024173 on 3cdc81fb: `acme-client` (ubuntu-latest, shard 2), chromium,
`pivot-rtl.spec.ts:122` failed its first attempt at line 167 (`expect(far).toBeGreaterThan(2)`,
received 2) and passed on retry. This batch did not touch the pivot.

**Root cause: the test read the focus before the grid rendered.**
- The pivot handles each arrow key at once: it moves the active cell, which is a signal, and sets
  the scroller's offset synchronously. The focus follows only after Angular renders (`moveTo` ->
  `refocusAfterRender`, which uses `afterNextRender`).
- The test confirmed `aria-colindex` 2 after the first press, pressed eight more times, and polled
  `scrollLeft` (already set by the keydowns). It then read the focused cell's `aria-colindex`
  once, with no wait.
- On a loaded runner, input tasks can run ahead of the render. So that read can still see the
  cell from the first press: 2 is exactly the column focus had before the eight presses.
- Shown locally with a diag spec (not committed), over 12 runs at CPU x1 and x4. When the nine
  keydowns run in one task, the focused element still reads `aria-colindex` 1 right after them,
  and 6 (the row's end) two frames later. Pressed one by one, it reads 6 at the read.
- 25 local runs of the original test at `--repeat-each 25` all passed, so the race needs CI's load
  to show. The product behaves as specified: focus lands on the active cell in the frame after
  the move. Lane reuse from PC-FB32 is not involved, since the read saw the column from before
  the presses, not a reused cell's.

**Fix (test only).** The read now waits for the focus to reach the column the presses lead to:
`min(1 + 9, aria-colcount)`, the ninth column after the row header, or the row's last. It also
asserts that the grid has columns past the second. This is stronger than before: it pins where
the focus lands rather than only that it moved.

**RC-1.** The spliced note in the implementer notes is rewrapped, and its first sentence now says
that `ɵrevalidate` also skips when a sync sent since `since` is stored. The "Review CI fixes 1"
section is committed as the reviewer wrote it.

**Checks** (Windows 11, `--retries 0 --workers 1`, container SQL). The client is untouched, so it
was not rebuilt and no unit suite applies.
- Acme E2E `lint` and `typecheck` passed.
- `pivot-rtl.spec.ts`, chromium and chromium-ar, `--repeat-each 10`: 80 of 80 passed.
- `report-keyboard.spec.ts` "Enter on a pivot's value cell drills, and Back returns to its row",
  chromium and chromium-ar, `--repeat-each 10`: 20 of 20 passed.
