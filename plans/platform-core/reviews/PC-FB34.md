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
  `refresh` now runs through a private `#refresh(tenantId, docs, trigger, requested)`, and a new
  internal `ɵrefreshSince(tenantId, docs, trigger, since)` dates the call at `since` instead of at
  the call. Nothing else changes: the coalescing, the lock, the re-read, the throttle and the
  other triggers' tests are as before. The `ɵ` member stays off the API golden (api:check passes
  unchanged).
- `TmLeadership` (`client/projects/core/tellma-core/leader/src/tm-leadership.ts`): when the stored
  stamp does not show a sync since the page last came back (`seenSince`), the election's
  revalidation calls `ɵrefreshSince(t, ['tenant'], 'leader', seenSince)`. It then queues behind a
  sync in flight on the sync lock, and its re-check, after that sync is stored, finds it sent
  since `seenSince` and ends. A warm launch, a return from the back-forward cache or a freeze, and
  a stamp ahead of the clock still revalidate, as before.

**Tests.**

- Refresher (`tm-cache-refresher.spec.ts`, "the sync lock"): "ends at the check a dated refresh
  that a sync in flight when it was called answered, sent after its date" (one sync), and "syncs
  a dated refresh once the throttle ends when the sync in flight was sent before its date" (two
  syncs, the second at +2 s). The first fails when `ɵrefreshSince` dates the call at the call, as
  `refresh` does (checked, then restored).
- Leadership (`tm-leadership.spec.ts`): the election test now pins that the revalidation is dated
  at `performance.timeOrigin`, and the pagehide/freeze return test that it is dated at the return.
  `TmRecordingRefresher` (`tm-leader.testing.util.ts`) records `ɵrefreshSince` calls with their
  `since`.
- E2E (`multi-tab-polling.spec.ts`): after the visible phase, the flow asserts that the context
  sent exactly one sync before `shown` (the cold entry's), so the second sync fails the test
  deterministically wherever it lands, not only when the runner's timing puts it inside the
  window. The visible and follower phases' gaps are noted as annotations (`leader gaps`,
  `follower gaps`) on every run, so the next triage reads them from a passing report too. Against
  the build without the fix this run failed at the new assertion ("Expected: 1, Received: 2"). The
  58 s floor and the rest of the flow are unchanged; nothing was widened.

**PC-F155 (the Windows twin).** Not the same cause. PC-F155's two shapes were the follower phase's
1 ms clock race (`:133`, one sync where two were expected; fixed in PC-FB12) and real tabs not
hiding one another on the Windows runner (`:110`; PC-F224, fixed in PC-FB29 by opening tabs with
`window.open`). Neither is a short gap. The second sync did happen on Windows too, on every run,
but Windows' slower boot put `shown` after it, as locally, so it never entered the visible window;
the new count assertion now covers both OSes.

### Deviations

1. Spec 0025 §7.2 step 2 has the leader call `refresh(t, ['tenant'], 'leader')` on election, and
   §5.3 step 3 ends a forced call only for a sync sent after the call. The election's revalidation
   is instead dated at the page's last return (`seenSince`: its load, or its return from the
   back-forward cache or a freeze), through the internal `ɵrefreshSince`, so a sync sent since then,
   one in flight at the election included, ends it. This completes PC-108's deviation 3 (no
   revalidation when the page already saw a sync), which had no row in the amendments register;
   §7.2 step 2 and §5.3 step 3 need the wording if it is accepted. `TmCacheRefresher`'s public
   contract (§5.3's sketch) is unchanged.

### Open risks

- The e2e count assertion assumes the follower's warm launch sends no sync before `shown` (it
  revalidates through the leader and through response headers whose tags it already holds). The
  three recorded runs (one sync before the fix's second) and the five runs below agree; a header
  that reports a moved tag in that window would now fail the flow at the count, with the count in
  the message.
- `@tellma/core/leader` measures 4.10 KB against its 4.1 KB ceiling (size:check "ok"); the call
  site grew by a few bytes.
- The test is `@nightly`, so CI's PR tier never runs it; landing needs a dispatch that runs it
  green (D-553).

### What reviewers should examine hardest

- Whether dating the revalidation at `seenSince` can skip a revalidation that is needed: a sync
  sent after the page came back but answered from older server state, or a failed sync (which
  stores no stamp, so the dated call still syncs).
- The refresher refactor: `#refresh` must behave exactly as the old `refresh` for every existing
  caller (`requested` is now an argument, computed by `refresh` at the call).
- The e2e count assertion's robustness on the Windows runner, where the flow's timing differs.

### Local checks

All on Windows 11 (no Linux runner was available locally), chromium, with
`TELLMA_E2E_SQL=container` and the Acme client built once per tree (`TELLMA_E2E_WEBROOT`).

- E2E, before the fix: the scratch recording (3 runs, `--repeat-each 3 --retries 0 --workers 1`)
  as above; then `multi-tab-polling.spec.ts` with the new count assertion against the old build:
  failed at the count, "Expected: 1, Received: 2" (reproduces the bug deterministically).
- E2E, with the fix: `multi-tab-polling.spec.ts --repeat-each 5 --retries 0 --workers 1`: 5 of 5
  passed (5.2-5.3 min each). Gaps, leader in front / follower in front: 60003 / 60187,
  60013 / 59998, 60003 / 59992, 60016 / 60158, 60007 / 60193 ms. Each run's count was 1.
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
  `/report-studio` 12.48 of 12.5): all passed.
- Acme Release build (`pnpm --dir distributions/acme/src/Tellma.Distro.Acme.Client run build`):
  0 errors, 0 warnings; initialJs 243.71 (warn 244; 243.68 before), corePrimaryFirstFrame 55.70
  (56; 55.68 before), searchRoute 120.91 (121), detailsRoute 92.63 (93).
- Acme E2E `run lint` and `run typecheck`: passed.
- No .NET source changed, so no dotnet build, format or test ran.
