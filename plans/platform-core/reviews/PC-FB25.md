# PC-FB25: Chromium script-loss recovery reload, the synchronous route host, and chunk-loading races

## Implementer notes

PC-FB25 is a fix batch of five items (D-517): **PC-F141**, **PC-F135**, **PC-F165**, **PC-F223** and
**PC-F174**. PC-F141 and PC-F135 follow Ahmad's rulings of 2026-12-17 (D-549): D-477 question (2)
with D-514 for the recovery reload, and the D-537 addendum for the synchronous route host. The
recovery reload changes spec 0024 §4.4's chunk-failure rule, whose text is not yet amended: that is
deviation 1, under the SPEC-AMENDMENTS row "0024 §4.4".

### PC-F141: the recovery reload

**The Chromium bug.** A script the service worker answers from the Cache API reaches the page's
loader as a body plus side data (V8's code cache). When a GC in the worker closes the stream
callback pipe before the side data is read, `ServiceWorkerSubresourceLoader` fails the whole script
with net::ERR_ABORTED. This is Chromium issue 587018903, fixed by commit
bba627ef8072e7a1ab29a448e147c8f38df4e650 ("[ServiceWorker] Reset StreamWaiter before waiting on
cached metadata"), first in Chrome 161.0.8213.0. chromiumdash's milestone API (fetched 2026-12-17)
schedules Chrome 161's stable release for **2027-01-19** (early stable 2027-01-06). That date is
projected, not reached, so the comment's removal date of 2028-01-19 is projected too.

**The one comment** is the header of `client/projects/core/tellma-core/src/boot/tm-script-recovery.ts`.
It covers:
- the bug, with the issue, the commit and the first fixed version;
- the workaround, and the four kinds and where each is heard;
- that nothing can recover when every first-party script is lost;
- the guards and the telemetry;
- when to remove it: 12 months after Chrome 161 reaches stable, and only if telemetry shows a
  negligible share, with the reason for 12 months.

It cites spec 0024 §4.4, and no PC, decision or plans/ references. Every call site carries a
one-line pointer to it.

**The mechanism.**
- `boot/tm-script-recovery.ts` is Angular-free and shared by the boot script and the app:
  - the key `tm.recovery` in session storage holds `{ at, kind, sent? }`;
  - `tmRecoveryAllowed(storage, kind, now)` returns false when a mark lies in `[now - 30 s, now]`.
    Otherwise it writes the mark first and returns whether the write landed, so a refused or
    missing session storage never reloads (no loop guard, no reload);
  - `tmRecoverStartScripts(win, storage)` is the boot script's capture-phase window `error`
    listener: a target whose `type` is `module` (only module scripts have that) reloads once
    (kind `main`).
- `app/tm-chunk-recovery.ts`:
  - `TmChunkRecovery.reload(error, kind)` reloads only when all of these hold: the error is a
    module's (`tmIsChunkError`); `navigator.onLine`; no write is in flight; no page context or
    overlay is dirty (`state().dirty` or `form.dirty()`); and the guard allows;
  - `tmChunkFailure(injector, error, kind)` is the one function every chunk-error site calls. It
    runs the worker's update check first (`ready`/`failed` gives client-outdated), then the
    recovery. A reload returns a promise that never settles, so no error view flashes before the
    document goes. Otherwise it returns offline. A picker passes `false`, which shows offline with
    no update check and no reload, as before.
  - The telemetry `tm.sw.recovery-reload {kind, loaded}` goes once per mark:
    - from the first NavigationEnd of the next document (`ɵlanded`), with `loaded` true when that
      document started within 5 s of the mark;
    - or, with `loaded: false`, from the next failure if the reloaded document never landed.
    - The brief's example name `tm.chunk.…` fails the `tm/telemetry-names` lint, since `chunk` is
      not a platform area, so the event lives under `sw`, the area of the service worker the bug is in.

**Coverage, by kind:**

| Kind | Where it is heard | Call site |
| --- | --- | --- |
| boot | `bootstrapTellma` finds no `__tmBoot` in a production build | `src/app/bootstrap-tellma.ts` (dev mode keeps its console error) |
| main | tm-boot.js hears a module script's `error` event | `src/boot/tm-boot.script.ts` → `tmRecoverStartScripts` |
| route | the root's NavigationError on any navigation (D-514's first-navigation reload is folded in, and now covers later navigations too), and the route host's own load | `src/app/tm-app.ts` `TmNavigationFailure`, `src/routes/tm-route-host.ts` `load()` |
| lazy | each chunk-error view and lazy load that showed offline | `attention-pages/src/tm-chunk-load.ts`, `admin/src/tm-admin-chunk-error.ts`, `support/src/tm-support-chunk-error.ts`, `dashboards/src/tm-dashboard-chunks.ts`, `search/src/tm-search-host.ts` (ɵchunkFailed, offline only in a picker), `search/src/tm-search-state.ts` (the error views, not in a picker), `details/src/tm-details-controller.ts` (layout, not in a picker), `admin/src/settings/tm-settings-page.ts` (Entities), `attention-pages/src/tm-notification-settings-body.ts` (error views) |

Not wired:
- `entity-editing/src/tm-lazy-picker-page.ts`: a modal over an edit form, so it never reloads.
- Startup Core and strings in `tm-app-init.ts`: these are JSON fetches, not modules, so the
  Chromium bug cannot lose them the way it loses scripts. Their `load-failed` page stays.

Under the CSP no inline script runs. So tm-boot.js and the main bundle can each only hear the
other's loss, and the comment says that nothing recovers when every first-party script is lost.

**Tests.**
- Unit (`src/boot/tm-script-recovery.spec.ts`, `src/app/tm-chunk-recovery.spec.ts`), one per guard:
  - one reload per window, and a reload again once the window has passed;
  - a mark from the future;
  - null or refusing storage never reloads;
  - the update check runs first: a newer version shows client-outdated with no reload;
  - unsaved changes refuse the reload: a dirty page, a dirty dialog form, a write in flight;
  - offline refuses the reload;
  - a failure inside the window shows offline and reports the earlier reload as not loaded;
  - `ɵlanded` reports once, with `loaded: true`;
  - the main bundle's listener, with non-module errors ignored.
- `src/app/tm-app.spec.ts`: D-514's tests are rewritten for the guarded reload, on first and later
  navigations, a failure inside the window, the landed report, and Try again.
- `src/routes/tm-route-host.spec.ts`: the route host reloads once on a lost page chunk and keeps
  its skeleton.
- `provideTellmaTesting()` now provides a recovery that declines and reports nothing. So no unit
  test of any app reloads its runner's page, and the chunk-error views keep showing in existing
  tests.
- E2E, `distributions/acme/test/Tellma.Distro.Acme.E2E/specs/recovery-reload.spec.ts`:
  - with the worker blocked, a route's chunks fail with ERR_ABORTED;
  - one reload lands on the home with no error view, and the mark reads `sent`;
  - a second loss inside the window shows the offline view in the same document.
  - Results: 10 of 10 on chromium and chromium-ar (`--repeat-each 5 --retries 0 --workers 1`).
  - **Revert proof:** an uncommitted change made `TmChunkRecovery.reload` decline, and that tree
    was built and run on its own webroot. The spec failed 4 of 4 (`--repeat-each 2`), at "one
    reload lands on the home". The source was restored and checked byte-for-byte against its kept
    copy.
- `specs/chunk-retry.spec.ts` now spends the tab's recovery first (it seeds the mark), so its flows
  still exercise the offline view and Try again.

**Budgets** (deviation 2): see "Budgets" below.

### PC-F135: the synchronous route-host path

When the page's component has settled in memory, the Entities chunk too on an entity route, the
tenant's launch documents are in memory and its language and calendar are loaded, `TmRouteHost.load()`
creates the page before the host first renders, with no task in between. It does this through:
- the settled-component cache, `TM_SETTLED_COMPONENTS` in `routes/tm-route-hosts.ts`, which
  `tmResolveComponent` fills;
- `TmLaunchCache.ɵwarmIn` (new);
- `TmLocalization.ɵready()`, which now returns `null` when everything is loaded.

Otherwise the skeleton path is unchanged. `TmUrls.preload` loads the page's component through
`tmResolveComponent`, so a highlight's or hover's preload fills the cache. No record preload was
added: 0024 §9.4 stands, and 0030 §7 and 0025 §15 are not amended.

- **A host that is already showing a page always takes the skeleton's path.** One example is the
  search route reused for another entity. Without that guard, the reused host kept its page
  instance and only received new inputs, where before it created the page anew. This showed up in
  the e2e as a search page that stayed `aria-busy`: path-picker-rtl :86 failed 2 of 3 on
  chromium-ar with `--workers 1`, and the same test against a build of HEAD passed 6 of 6. With the
  guard it passed 4 of 4, and the whole file passed 36 of 36. It is checked by the unit test
  "creates a reused route's page anew for another entity, though its code is in memory", which
  fails without the guard (checked) and passes with it.
- Unit: `tm-route-host.spec` "creates a page whose code, launch documents and language are in
  memory in its navigation's render, with no skeleton". It fails with the path disabled (checked)
  and passes with it.
- `shell/src/launcher/tm-launcher.spec.ts`: one launcher test held the map page's load open
  through `tmLoadTestPage`. With the synchronous path, the credit review's code is already in
  memory, so the map page could show at once and the held loader never ran ("render is not a
  function", intermittent). The map page now has a loader of its own that delegates to
  `tmLoadTestPage`, so its first visit still loads.
- `TmLocalization.ɵready()` checks for a torn-down app before reading any signal, as it did
  before. Reading them first raised NG0205 as unhandled rejections in the provide-tellma spec.
- Probes:
  - `specs/search-feedback.spec.ts`: the Enter probe loses its `test.fail()` and its known-gap
    comment. It had no `@quarantine` tag left in the file.
  - `specs/page-state-return.spec.ts`: `PAGE_FRAME = 3` is removed. The frames before the page
    must now be details frames only (no skeleton), and the page's first frame must paint its rows.
  - Results: frame 1 is reached. search-feedback (both @perf probes, the Enter one with no
    `test.fail`) and page-state-return (both tests) passed 24 of 24 on chromium and chromium-ar
    (`--repeat-each 3 --retries 0 --workers 1`).
- Cost: corePrimaryFirstFrame 56.76 with the path and its reuse guard against 56.66 without
  (+0.10 KB, Acme Release), and initialJs 245.38 against 245.31.

### PC-F165: the Entities Try-again route-host test

**Root cause:** a test race, fixed on platform-core before this batch.
- The test asserted `aria-busy` cleared at the first settle where the error view had gone.
- But the in-place load then waits for the search entry point's chunk (a real dynamic import in the
  unit runner) and the launch and language awaits, which take more tasks than `tmSettle`'s five.
- PC-166's e3dfd805 changed the test to wait until the error view is gone *and* `aria-busy` is
  cleared. pc-f5 (PC-208 at 4aa361d0) was cut before e3dfd805: its tree holds e3dfd805's parent
  90ec1a28 but not e3dfd805. So it ran the old assertion and failed on every run.

**Verified on this branch:**
- the current test passes, 33/33 for the route-host spec before items 1 and 2, and 35/35 after;
- with the old assertion restored (uncommitted), it fails 2 of 2 runs;
- the spec already matches the ruled behaviour. A non-module failure (the Entities metadata fetch)
  shows offline, Try again loads in place, and nothing reloads. The recovery leaves it alone,
  because `tmIsChunkError` is false for `Failed to fetch`.

No change to the test was needed.

### PC-F223: warm-launch chunk failures

Re-checked on this branch's webroot: every `@quarantine` test in warm-launch.spec, on chromium and
chromium-ar, `--repeat-each 3 --retries 0 --workers 1`. Result: 35 of 36 passed.

The brief's line numbers are the CI runs' and have moved; each maps to today's test as follows.

| CI line (project) | Today's test | Result | PC-F141 family | Lift candidate |
| --- | --- | --- | --- | --- |
| :386, :418 (chromium-ar) | :394 a role's page and the Invoicing settings tab within a second | 6/6 | yes: their CI failures were chunk ERR_ABORTED and then the offline view | yes |
| :434's CI row (My settings, Language & region, chromium-ar) | :434 | 5/6; the failure was a timing miss (median 1024 ms against 1000), with no lost chunk and no offline view | its CI failure, yes; this miss, no | yes for the recovery, but it stays timing-sensitive on chromium-ar |
| :500 (chromium-ar) | :558 the reports page, its tabs a menu button, draws its rows | 6/6 | yes | yes |
| :506 (chromium-ar) and the reports page's draw (chromium) | :507 (loop at :496) the reports page shows its chrome and skeleton / draws its output | 12/12 | yes | yes |
| :732 (chromium) | :831 (loop at :829) the studio of a stored pivot | 6/6 | yes | yes |

None was lifted.

### PC-F174: openPanel

**Product:** not a product issue. `#attach` in `tm-search-host.ts` answers only the last press made
while the chunk loads, so a double press opens the panel once. A press during loading never
reverses it, and the button reads closed (`aria-expanded="false"`) until the panel opens, so the
helper's state read is honest.

**Helper** (`support/entity.ts`, local to `openPanel`): after the panel's content shows, it waits
two animation frames and confirms the page still holds the panel open and its content still shows,
before returning. Otherwise `toPass` retries, and a retry presses only while the page reads it
closed. Nothing else in the file changed (pc/PC-FB24 also edits it).

**Results**, on chromium and chromium-ar, `--repeat-each 3 --retries 0 --workers 1`:
- path-picker-rtl.spec, whole file, including the quarantined :129 and :209: 36 of 36;
- entity-axe :84, light and dark: 12 of 12;
- expression-editor :361: 6 of 6;
- chunk-retry.spec: 18 of 18.

With default parallel workers, the same specs failed often on this machine, through the localhost
service-worker stall: a chunk sat in the worker, and settleSearch or openPanel timed out. That was
before the reuse guard was found (see PC-F135), so those runs mixed both causes. The serial runs
above are on the final build.

### Budgets

| Budget | Before | After | Level |
| --- | --- | --- | --- |
| Acme corePrimaryFirstFrame | 56.18 | 56.75 to 56.76 across the last builds (PC-F141 +0.48, PC-F135 +0.10) | 56.6 → **56.8** |
| @tellma/core `.` | 57.74 | 58.32 | 58.2 → **58.35** (budgetNotes entry) |
| Acme bootScript (2 tables) | 3.30 | 3.42 | 3.4 → **3.55** (base 3 → 3.15) |
| boot script, platform English only | ~3,065 B | 3,184 B (3.11 KB) | 3 KB → **3.15 KB** |
| Acme initialJs | 244.89 | 245.38 | warn 245.5 (not crossed; 0.12 KB left) |
| searchRoute / detailsRoute | 120.97 / 92.30 | 120.96 / 92.33 | 121 / 93 |
| admin, attention-pages, dashboards, support | | each 0.02 to 0.05 smaller | |

Savings taken:
- D-514's first-navigation reload and its navigation-timing read are gone.
- The route host and seven lazy sites share `tmChunkFailure` in place of their own update checks.
- On the boot side:
  - the listener reads one property;
  - the guard has no optional chaining (the boot target down-levels it) and no separate validity
    check;
  - a refused reload leaves the page as it is rather than drawing the boot page.

Further savings would mean dropping the main-bundle coverage the ruling asks for.

**Deviation 3: the boot script's 3 KB cap.** Spec 0024 §4.2 caps tm-boot.js at 3 KB gzip.
- At HEAD the English-only script stood about 7 bytes under that cap, so any boot-side recovery
  crosses it.
- The main bundle's loss can only be heard from tm-boot.js under the CSP.
- So I raised the boot script's base level to 3.15 KB, and §4.2 needs Ahmad's ruling: amend 3 KB
  to 3.15 KB, or drop the boot-side `main` detection (about 0.12 KB).

### Deviations

1. The recovery reload changes spec 0024 §4.4's chunk-failure rule, under the SPEC-AMENDMENTS row
   "0024 §4.4": one guarded automatic reload per tab per 30 s, for boot, main, route and lazy
   scripts, before the offline view.
2. corePrimaryFirstFrame and @tellma/core `.` are raised under D-031, measured as above.
3. The tm-boot.js cap is raised from 3 KB to 3.15 KB, against spec 0024 §4.2's 3 KB, pending
   Ahmad's ruling.
4. A lost main bundle whose reload the guard refuses keeps today's view: the page the boot script
   drew. No new boot page reason is drawn.
5. The unsaved-changes guard is conservative. Any dirty page or overlay context, or any write in
   flight, refuses the automatic reload, even where drafts would keep the changes; the chunk-error
   view's Try again still reloads on the user's press.
6. The telemetry event is `tm.sw.recovery-reload`, not the brief's example `tm.chunk.recovery-reload`,
   which the telemetry-names lint rejects.

### Quarantine lift candidates (none lifted, per the brief)

PC-F141 family (chunk, tm-boot.js or main ERR_ABORTED, then the offline view or a boot stall).

| Test | Line | Flaky row (LEDGER) |
| --- | --- | --- |
| warm-launch.spec "a role's page and the Invoicing settings tab show ... within a second with every server request held" | :394 | "warm-launch.spec:386 ... (chromium-ar, ubuntu)", PC-FB18 |
| warm-launch.spec "My settings, showing Profile, and its Language & region section ..." | :434 | "warm-launch.spec My settings Language & region (chromium-ar)", PC-F222. The local re-check passed 5/6; its one miss was timing (1024 ms against 1000), not a lost chunk |
| warm-launch.spec "the reports page shows its chrome and skeleton within a second ..." / "the reports page draws its output in place of its skeleton with no shift" | :496-:507 | ":506 ... (chromium-ar, ubuntu)" and "the reports page draws its output ... (chromium, ubuntu)", PC-FB14 |
| warm-launch.spec "the reports page, its tabs a menu button, draws its rows ... with no shift" | :558 | "warm-launch.spec:500 ... (chromium-ar, ubuntu)", PC-FB16 |
| warm-launch.spec "the studio of a stored pivot draws its panel and its preview ..." | :829-:831 | "warm-launch.spec:732 ... (chromium, ubuntu)", PC-FB17 |
| settings.spec "replaces a secret without ever showing it, then clears it" | :276 | "settings.spec.ts :266 ... chunk ERR_ABORTED ... offline view", PC-183 |
| pager-rtl.spec | :35 | chunk-*.js ERR_ABORTED at boot, then the offline view; PC-F157 |
| type-to-search.spec | :97 | chunk-*.js ERR_ABORTED at boot, then the offline view; PC-F157 / PC-B06 |
| search-axe.spec (light, search tree and tiles) | :276 | chunk ERR_ABORTED boot stall; PC-F157 |
| search-page.spec "the customers show their declared columns ..." | :119 | "search-page.spec:118 ... offline screen ... boot stall", PC-B06 |
| view-toggle.spec (768) | :100 | "view-toggle.spec:98 ... chunk ERR_ABORTED ... ChunkLoadError", PC-216 |
| shell-warm.spec | :75 | main and chunk-*.js ERR_ABORTED boot stall; PC-F157 |
| keyboard-only.spec | :125 | main and chunk-*.js ERR_ABORTED boot stall (the :113/:200 rows are PC-F143's) |
| tree-rtl.spec | :129 | tm-boot.js ERR_ABORTED boot stall; PC-213 |

Not PC-F141's (left as they are):
- path-picker-rtl :129/:209 and expression-editor :361 (PC-F158, the Filters popup);
- shell-axe :169 and tenant-shell :156/:175 (PC-F129 and the socket hang-up);
- report-journeys :563.

### What reviewers should examine hardest

- The never-settling promise from `tmChunkFailure` on reload: every caller awaits it, so nothing
  after the reload runs. Check that no caller holds a lock or a busy state that matters across the
  unload.
- `#unsaved()` reads `TmPageContexts.current()` and `overlays()` untracked. Check that a page whose
  dirty state lives outside its context (if any) is not missed.
- The synchronous path must never keep a page instance across a reused host. The guard is
  `this.#state().view !== 'page'`, read inside the untracked load. Check that no other way of
  reaching `load()` with a page shown (Try again, the entity effect) can bypass it.
- The synchronous path's conditions (`known && entities loaded && ɵwarmIn && !ɵready()`): `ɵready()`
  starts the language load as a side effect when not ready. The async path then joins it through
  the localization's own once-only promise.
- The boot listener now attaches whatever the boot decided (it saves bytes): a lost main bundle
  while the boot page shows reloads once and draws the same page.

### Open risks

- **The full `ng test core` run on this machine is load-sensitive.**
  - The first full run had 20 failures, nearly all 4 s or 15 s wait timeouts in files this batch
    does not touch.
  - Rerunning the 13 failing files left 3 failures: one in report-studio, one in the launcher and
    the new route-host test.
  - The launcher failure was real and is fixed.
  - The other two pass in a smaller run.
  - The second full run passed all 4,914 tests, apart from the two NG0205 rejections, now fixed.
  - The new route-host test still times out "the first page shows" under heavy load. It is the only
    test whose rig replaces the test feature.

- With the guard window at 30 s, two separate script losses within 30 s show the offline view the
  second time. This is intended.
- The e2e host on this machine: LocalDB (MSSQLLocalDB, 15.0.4382.1) is stopped and fails to start
  ("SQL Server process failed to start"), as in D-486. The e2e here ran on the documented SQL
  container (`TELLMA_E2E_SQL=container`) with the locally present `mssql/server:2022-latest` image.
- Every e2e result above ran with `--workers 1`. With parallel workers, the localhost
  service-worker stall made the search specs fail often on this machine (chunks queued in the
  worker). CI on ubuntu is the real judge of the lift candidates.
