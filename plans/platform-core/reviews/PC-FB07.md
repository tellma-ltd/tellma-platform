# PC-FB07: e2e sign-in file lock, report-journeys redirect, two report quarantines, membership window race

## Implementer notes

PC-FB07 is a fix batch (D-517) of five items: PC-F212, PC-F216, PC-F202, PC-F203 and PC-F204. None
has a CHECKPOINTS.md entry; each is scoped by its LEDGER row and the brief. Four are fixed in commit 1
on `pc/PC-FB07`. **PC-F203 is dropped from the batch** (see below): it stays `@quarantine`d and
needs a trace from CI before it can be root-caused.

### What was built

**PC-F204: a one-hour membership window read "Scheduled" instead of "Active until"** (product,
`client/projects/core/tellma-core/admin/src/users/tm-user-memberships.ts`, and the same bug in
`client/projects/core/tellma-core/admin/src/roles/tm-role-members.ts`)

- Root cause: the `period` computed read the clock once, when it built its per-row function, and
  every cell then compared its window against that one instant. The computed is rebuilt only at a
  minute boundary or a language switch. "Now" in the window editor writes the commit's instant
  floored to its minute (spec 0032 §4.1). So when a window is committed after a minute boundary
  that the function was built before, its start lies after the function's `now`, and the cell
  reads "Scheduled · start–end". The boundary effect sets no timer for it either, because the
  start is not in the future by a fresh clock read, so the cell stays "Scheduled" until the window
  ends. This matches the e2e symptom: it depends only on which side of a minute boundary the
  commit lands.
- Fix: the function reads the clock on every call (`this.#now()`), so a cell always classifies
  its window against the instant it is drawn. The computed still depends on the boundary and
  word signals, so every cell still redraws at each boundary.
- `tm-role-members.ts` has the same closure: a member added after the function was built read as
  scheduled. Fixed the same way. I added no role test; the users test covers the shared
  mechanism, and the role page's Period cell is built from the same helpers.
- Test (`tm-user-details.spec.ts`): "reads a window committed just past a minute boundary as
  active, not scheduled". The page renders at `NOW - 10 s`; the clock then moves to `NOW + 5 s`
  before the window editor commits "Now" for one hour. It asserts the stored bounds (`NOW`,
  `NOW + 1 h`) and that the Period reads `Active until …`. Against the reverted component it
  failed with "Scheduled · Nov 20, 2026, 9:00 AM–10:00 AM (GMT+3)", the e2e symptom.

**PC-F212: the shared sign-in helper sometimes failed with EPERM on Windows** (test infrastructure,
`client/projects/core/tellma-core-testing/e2e/tm-sign-in.ts`)

- Root cause: the helper writes the kept sign-in to a temporary file and renames it over the
  kept file. Another worker reads the kept file without the lock, and on Windows a rename onto a
  file that another process holds open fails with EPERM. A scratch probe confirmed it on this
  machine: EPERM while another process held the target open, success once it closed it. Antivirus
  scanners can hold either file open in the same way.
- Fix: a new `replaceFile` retries the rename on Windows only, for `EPERM`, `EACCES` and `EBUSY`,
  with pauses growing from 10 ms to 250 ms, for up to 10 s. Any other error, any error on another
  platform, or the deadline makes the failure final, and the temporary file is removed. Linux
  behaviour is unchanged: the first failure is final, as before, and POSIX rename replaces an
  open file anyway.
- No automated test: the race needs two processes and Windows. The probe is not checked in.

**PC-F216: report-journeys.spec.ts:536's navigation was cut short by a redirect to /** (test,
`distributions/acme/test/Tellma.Distro.Acme.E2E/specs/report-journeys.spec.ts`; TSDoc of
`signInAs` in `tm-sign-in.ts`)

- Root cause: the test signs in as the administrator in `beforeEach` and opens the app on `/1`.
  It then calls `signInAs(editor)`, which replaces the session cookies while the administrator's
  app is still running in the page. That app's next authenticated call, guard or
  `visibilitychange` check finds a different `sub` in the profile cookie and takes the
  changed-user path of spec 0024 §8.7: `location.replace('/')`. When that check lands during the
  test's `page.goto('/1/customers/<id>')`, the goto is interrupted ("navigation to … is
  interrupted by another navigation to /"). The product behaves as specified: a session swapped
  under a live app is another user, and the app must restart.
- Fix: the test leaves the app (`page.goto('about:blank')`) before swapping the session, so no
  app is left to notice the swap. `signInAs`'s TSDoc now says that a flow which switches users
  leaves the app first, unless the restart is what it tests.
- I found no other spec that swaps users on a live app and then navigates at once; the
  `beforeEach` sign-ins run before any app is open.
- I could not reproduce it locally (8 of 8 before the fix, under the same build). The fix is
  reasoned from the code and spec, not from a local repro.

**PC-F202: pivot-sticky.spec.ts:159 (now :195) "resized across its thresholds", leading cells 15 px
off** (test, `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/pivot-sticky.spec.ts`;
un-quarantined)

- Root cause, from CI run 48861883248 and a local rAF sampler (scratch only): after each viewport
  shrink, there is one rendered frame where the pivot's table still has the previous width. The
  pivot's widths come from its own ResizeObserver, which reports after layout; the signals it
  sets re-render on the next change detection, which runs in the next frame (zoneless). In that
  frame the table overflows the narrower scroller (for example 1394 px in 1225 px). Right to
  left, Chromium then offsets a `scrollbar-gutter: stable` scroller by the gutter's width
  (`scrollLeft` −15), so the sticky cells stand 15 px inside the table's start edge. A frame
  later the table is re-planned (1224 px), it fits, and `scrollLeft` returns to 0.
- The test waited for the host width and the sticky count, then read the leading cells. At the
  first width (1240 px) the sticky count, 3, is the same as at 1440 px, so the poll passes at
  once, and the read could land in the stale frame. CI's boxes match exactly: starts 15/295/391
  at 1240 px, then 0/280/376 at 1040 px, so the 1040 px read was "15 px off".
- Fix: the test reads the leading cells through a new `settledLeadingCells`, which reads them
  after two animation frames, repeatedly, until two reads in a row agree. The assertion itself
  is unchanged: every settled width keeps the same boxes, and the layout-shift check still covers
  the resizes. Locally, the boxes at all three widths are 0/280/376 once settled.
- I did not change the product. The one stale frame is how every ResizeObserver-sized component
  renders under zoneless change detection; removing it would mean running the pivot's change
  detection inside the observer's callback. That changes render timing in a fix batch, and a
  wrong move risks "ResizeObserver loop" errors. I flag it below instead.

**PC-F203: report-journeys.spec.ts:421 "a report is shared with a user", no grant row after the
pick — dropped from the batch**

- Not reproduced. Serially it passed 8 of 8 on chromium-ar, and the nightly quarantine job passed
  it 30 of 30 across three nights (runs 49351077461, 49132692190, 49001191010). A load run (24
  repeats on 8 workers) failed 8 of 24, but every failure was a different, load-only timeout: the
  share dialog still loading after 5 s (7), or Save still pending after 5 s (1). None was the CI
  symptom: a pick that adds no grant row.
- CI's log has only the assertion and the page watch; the trace from CI was not downloaded.
- The most plausible cause from reading the code is a click that commits nothing. In
  `tm-entity-picker.ts`, `onListboxClick` calls `activateActive(this.domActiveKey())`, and
  `activateActive` returns without a word when the key is undefined (aria has not marked the
  pressed row active) or the row is no longer in `resultItems` (the search state moved on, for
  example to `loading`, between the render and the click). Both would leave no grant row. I could
  not show either one happening, so I changed nothing; a fix needs a trace from a failing run.
- The test keeps `@quarantine`.

### Deviations

- PC-F203 dropped from the batch (not reproduced; stays quarantined).
- PC-F202 is fixed in the test only: the product's one stale frame after a resize stays.
- PC-F216 is fixed in the test only: the redirect is the product's specified changed-user path.
- PC-F212 adds a Windows-only retry; there is no automated test of the race.

### Open risks, and what reviewers should examine hardest

- **`period` calling `#now()` per cell** (`tm-user-memberships.ts`, `tm-role-members.ts`): each
  cell's draw, copy and find now reads the clock. Cells drawn at different instants within one
  pass could disagree across a boundary for one pass; the boundary effect redraws every cell at
  the boundary, so they agree again at once. Check that the clock read is cheap and that no
  caller relied on one `now` per pass.
- **`settledLeadingCells`**: check that waiting for two agreeing reads cannot hide a real shift.
  The boxes it returns are compared across widths as before, and a layout that never settles
  fails the poll.
- **The retry's error codes**: `EACCES` and `EBUSY` are retried with `EPERM`. Check that no other
  failure of the rename (a missing directory, say) can be retried for 10 s; those codes are
  `ENOENT` and are final.
- **For the orchestrator**: the pivot paints one frame with stale widths after each resize (and,
  right to left, a 15 px offset in that frame). This is a product question (run the pivot's
  change detection in the observer's callback, or accept it).
- **Found on the way, related to PC-F176** (the RTL pivot opens scrolled by its gutter): scratch
  probes in Chromium 149 show that a right-to-left `scrollbar-gutter: stable` scroller whose
  content overflows sideways sits at `scrollLeft` −15 when scrollbars are overlay or hidden
  (Playwright's `--hide-scrollbars`), and at 0 with classic scrollbars once it also overflows
  vertically. `overflow-y: scroll` without the stable gutter keeps it at 0 with hidden
  scrollbars. Setting `scrollLeft = 0` does not move it. This may help PC-F176; it is not fixed
  here.

### Checks run

- Client: `pnpm run lint` passed; `pnpm run typecheck` passed; `pnpm run typecheck:emitted` passed;
  `pnpm run build` passed; `size:check` passed (`@tellma/core/admin` 30.40 of 30.5, the
  `tm-role-members` chunk 3.83 of 4); `api:check` passed (124 reports, no change).
- Acme unit tests: 41 passed (9 files).
- Acme Release build: 0 errors, 0 warnings; initialJs 244.71 of 245, initialCss 9.63 of 40,
  searchRoute 117.81 of 118, detailsRoute 92.48 of 92.5, corePrimaryFirstFrame 56.49 of 56.5.
- `ng test core` on `tm-user-details.spec.ts` and `tm-role-members` specs: 77 passed (2 files). The new
  test failed against the reverted component.
- Acme E2E: `run lint` (prettier check) passed; `run typecheck` passed.
- e2e (D-515), Release build, `--retries 0`, `--repeat-each 10`, chromium and chromium-ar:
  pivot-sticky.spec.ts:195 20 passed; report-journeys.spec.ts:536 10 passed (chromium-ar; it skips
  on chromium by design); admin-keyboard.spec.ts:225 20 passed. Total 50 passed, 10 skipped, 0
  failed. Every test signs in through the changed helper.
- report-journeys.spec.ts:421 (PC-F203): 8 of 8 serially; 16 of 24 under 8 workers, with the
  load-only failures above.
