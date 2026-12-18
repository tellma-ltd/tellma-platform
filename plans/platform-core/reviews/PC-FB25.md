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
    (kind `main`), through `tmRecoverLostScript`, which (fix 1) reloads only while
    `navigator.onLine` and a service worker controls the page; `bootstrapTellma`'s `boot` path
    goes through it too, via `tmMissingBoot`.
- `app/tm-chunk-recovery.ts`:
  - `TmChunkRecovery.reload(error, kind)` reloads only when all of these hold: the error is a
    module's (`tmIsChunkError`); no write is in flight; no page context or overlay is dirty
    (`state().dirty` or `form.dirty()`); and the guard allows; and (fix 1) the worker's update
    check answered `none`, that is, a controlling worker reached the server and found no newer
    version: `disabled` (no worker) and `unreachable` show offline with no reload. Since `none`
    proves the server in reach, fix 1 dropped the separate `navigator.onLine` read (a saving);
  - `tmChunkFailure(injector, error, kind)` is the one function every chunk-error site calls. It
    runs the worker's update check first (`ready`/`failed` gives client-outdated), then the
    recovery. A reload returns a promise that never settles, so no error view flashes before the
    document goes. Otherwise it returns offline. A picker passes `false`, which shows offline with
    no update check and no reload, as before.
  - The telemetry `tm.sw.recovery-reload {kind, loaded}` goes once per mark, and (fix 1) only
    for a mark older than the document (`mark.at < performance.timeOrigin`):
    - (fix 1) once the next document shows its page (`ɵlanded`): the route host calls it after its
      first page has rendered, and the root's NavigationEnd only on a route without a route host;
      `loaded` is true when that document started within 5 s of the mark;
    - or, with `loaded: false`, from the next chunk failure before that.
    - For a `lazy` mark, `loaded` says the page showed again, not that the chunk did: the lazy sites
      share no point where their content shows (two are `@defer` blocks).
    - The brief's example name `tm.chunk.…` fails the `tm/telemetry-names` lint, since `chunk` is
      not a platform area, so the event lives under `sw`, the area of the service worker the bug is in.

**Coverage, by kind:**

| Kind | Where it is heard | Call site |
| --- | --- | --- |
| boot | `bootstrapTellma` finds no `__tmBoot` in a production build, online under a worker | `src/app/bootstrap-tellma.ts` → `tmMissingBoot` (dev mode keeps its console error) |
| main | tm-boot.js hears a module script's `error` event, online under a worker | `src/boot/tm-boot.script.ts` → `tmRecoverStartScripts` |
| route | the root's NavigationError on any navigation (D-514's first-navigation reload is folded in, and now covers later navigations too), and the route host's own load | `src/app/tm-app.ts` `TmNavigationFailure`, `src/routes/tm-route-host.ts` `load()` |
| lazy | each chunk-error view and lazy load that showed offline | `attention-pages/src/tm-chunk-load.ts`, `admin/src/tm-admin-chunk-error.ts`, `support/src/tm-support-chunk-error.ts`, `dashboards/src/tm-dashboard-chunks.ts`, `search/src/tm-search-host.ts` (ɵchunkFailed, offline only in a picker), `search/src/tm-search-state.ts` (the error views, not in a picker), `details/src/tm-details-controller.ts` (layout, not in a picker), `admin/src/settings/tm-settings-page.ts` (Entities), `attention-pages/src/tm-notification-settings-body.ts` (error views), and (fix 1) `admin/src/users/tm-user-preferences-dialog.ts` (the Notifications section) |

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
  - (fix 1) behind a live worker that controls the page: the chunks the document has not loaded are
    dropped from the worker's caches and the worker's own fetch of each aborts, so the worker
    answers the page with a failure while its update check reaches the server (`none`);
  - (before fix 1: with the worker blocked, a route's chunks failed with ERR_ABORTED);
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
| Acme corePrimaryFirstFrame | 56.18 | 56.75 to 56.76 across the last builds (PC-F141 +0.48, PC-F135 +0.10); fix 1: 56.85 (+0.09) | 56.6 → **56.8**; fix 1 → **56.9** |
| @tellma/core `.` | 57.74 | 58.32; fix 1: 58.42 (+0.10) | 58.2 → **58.35** (budgetNotes entry); fix 1 → **58.45** (budgetNotes entry) |
| Acme bootScript (2 tables) | 3.30 | 3.42 | 3.4 → **3.55** (base 3 → 3.15) |
| boot script, platform English only | ~3,065 B | 3,184 B (3.11 KB); fix 1: 3,224 B (3.15 KB lies at 3,225.6 B) | 3 KB → **3.15 KB** (interim, D-556) |
| Acme initialJs | 244.89 | 245.38; fix 1: 245.49 (251,379 B against the warn line's 251,392 B) | warn 245.5 (not crossed; 13 B left) |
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
2. corePrimaryFirstFrame and @tellma/core `.` are raised under D-031, measured as above; fix 1
   raised them again (56.9 and 58.45) for Review 1's scope and report changes, after a savings pass
   that took 0.02 KB on the first frame and 18 B of initialJs.
3. The tm-boot.js cap is raised from 3 KB to 3.15 KB, against spec 0024 §4.2's 3 KB: the
   orchestrator's interim ruling D-556, until the recovery reload is removed, when the base returns
   to 3 KB. Fix 1 measured 3,224 bytes with the platform's English strings.
4. A lost main bundle whose reload the guard refuses keeps today's view: the page the boot script
   drew. No new boot page reason is drawn.
5. The unsaved-changes guard reads what pages report: a page or overlay context whose state says
   `dirty`, or whose form is dirty, or any write in flight, refuses the automatic reload, even
   where drafts would keep the changes; the chunk-error view's Try again still reloads on the
   user's press. A page that reports no `dirty` may reload with its drafts alone: fix 1 made the
   dashboard page report it (Review 1 found it did not), and the details pages already do.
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

### Fix 2: initialJs headroom

Measured on the branch after merging origin/platform-core 270ca207, with Acme Release builds and
gzip level 9 over the 14 initial files.

| Tree | initialJs | Saved |
| --- | --- | --- |
| Base (fix 1 merged with 270ca207) | 251,389 B (245.50 printed; 245.497) | |
| tmButton's dev checks behind `ngDevMode` | 251,078 B (245.19) | 311 B |
| plus tm-icon's unknown-name error behind `ngDevMode` | 250,964 B (245.08) | 114 B |

- Total: 425 B. The final tree, which differs from the last row only in formatting, measured
  250,961 B (245.08), which leaves 431 B (0.42 KB) under the 245.5 warn line. searchRoute is 120.97,
  detailsRoute 92.32, corePrimaryFirstFrame 56.85 and bootScript 3.46, all unchanged.
- The two `isDevMode()` guards already folded their calls away in production, but each guarded a
  class method, and the bundler keeps class methods. So the button's three warnings, with their two
  render hooks, and the icon's error with its once-per-name map shipped unused. Each check is now a
  module function behind `typeof ngDevMode !== 'undefined' && ngDevMode`, which the production build
  folds to `false`, so the function and its text are dropped.
- Development behaviour is unchanged: Angular defines `ngDevMode` in development builds and tests. This is the pattern the grid, the entity pickers and tm-qx already use.
- corePrimaryFirstFrame stays at 56.85: both files are @tellma/core-ui, not the core primary.
- No ceiling was changed.

## Review 1

Reviewed commit 6da78c24 against base 299cf43a by reading the diff, the tests and the specs. Per
D-424 nothing was built or run. Where a claim can only be settled by a run, the finding says so.

### Findings

**R1-1 (major): `loaded` in `tm.sw.recovery-reload` reads true for a reloaded document whose page
chunk is lost again.**
- Where: `client/projects/core/tellma-core/src/app/tm-chunk-recovery.ts:51-52` (`ɵlanded`), called
  from the root's first `NavigationEnd` (`src/app/tm-app.ts:53`).
- The route host is the route's component. It starts loading the page's chunk in an effect, after
  the navigation has activated, so `NavigationEnd` always fires before that chunk settles. The same
  holds for every lazy site.
- Failure scenario: a route-kind reload's new document reaches `NavigationEnd`, and `ɵlanded`
  reports `{ kind: 'route', loaded: true }` and writes `sent: true`. The page chunk is then lost
  again. `reload()`'s `#report(() => false)` (`:67`) is a no-op because this document has already
  reported, the guard refuses, and the user sees the offline view. Telemetry still says the reload
  loaded.
- Why it matters: route losses through the route host are the dominant kind (the e2e's own case),
  so `loaded` is wrong exactly where the ruling needs it, as the measure of whether the workaround
  works.
- A second, smaller error: `reload()` also reports `loaded: false` for a mark that this same
  document has just written. Two failures before the first landing (the first reloads, the second
  finds the fresh mark) record a reload that has not happened yet as failed, and mark it sent.
- Tests: `tm-chunk-recovery.spec.ts` tests `ɵlanded` on its own. The e2e reads only `kind` and
  `sent`. No test catches either error.
- Suggested fix:
  - Report `loaded: true` once the reloaded document has shown its page: from the route host's
    `#show`, or its first rendered page, with the root's `NavigationEnd` kept only for routes that
    have no route host.
  - In `reload()`, report only a mark older than this document (`mark.at < performance.timeOrigin`).
  - Add a unit test: a mark at `timeOrigin`, a landed navigation, then the route host's chunk lost
    again, expecting one event with `loaded: false`.

**R1-2 (major): the `boot` and `main` wiring, and the nine lazy call sites, have no test that fails
when they break.** The ruling names all four kinds. Only the shared functions are tested.
- `boot`: the new production branch of `bootstrapTellma`
  (`src/app/bootstrap-tellma.ts:44-50`) has no test. `bootstrap-tellma.spec.ts` covers only the
  dev-mode message.
- `main`: removing the call `tmRecoverStartScripts(win, sessionStorage)` from
  `src/boot/tm-boot.script.ts:60` fails nothing.
  - `boot-template.spec.mts:126` stubs `addEventListener: () => undefined` on the rendered script's
    fake window.
  - `tm-script-recovery.spec.ts` drives the function directly, not the generated tm-boot.js.
- `lazy`: `provideTellmaTesting()` now supplies a recovery that declines.
  - A site that kept its old update check, dropped `ɵtmChunkFailure`, or passed `false` would still
    show `offline`, which is what its existing tests assert.
  - Those sites are the admin and support chunk-error views, `tm-chunk-load`, notification
    settings, dashboards, the search host and search state, the details layout, and the settings
    page.
  - No spec outside the four core files touches `TmChunkRecovery`.
- Suggested fix:
  - Record listeners in boot-template.spec's fake window. Dispatch an error whose target is
    `{ type: 'module' }`, and assert one reload and a `main` mark.
  - Make the boot branch testable, for example with the dev flag as a parameter or `TM_DEV_MODE`,
    and assert one reload and a `boot` mark.
  - Give each lazy site's spec a spy recovery (`{ reload: vi.fn(() => false), ɵlanded() {} }`) and
    assert `reload` is called with `'lazy'`, and never in a picker. An e2e for `main` is cheap too:
    abort `main-*.js` once with the worker blocked.

**R1-3 (major, needs a ruling): tm-boot.js at 3,184 B against spec 0024 §4.2's 3 KB cap.**
- Where: `client/projects/core/tellma-core-tools/src/checks/budgets.ts:354-367` and
  `client/tools/tests/boot-template.spec.mts:156`.
- The cap is spec text, not a budget ceiling, so D-031 does not cover raising it. The implementer
  rightly declared it as pending a ruling, but the commit already ships the raised level.
- The savings pass touched only the new code: one property read, no optional chaining, no boot page
  on refusal. No pass over the rest of the boot script is reported, against the 112 B needed.
- Recommendation: keep the boot-side `main` check.
  - The ruling explicitly asks for the main bundle's loss to be caught "as far as one first-party
    script can detect the other's".
  - D-477's catches show the main bundle and its preloaded chunks failing in the same burst as the
    other scripts.
  - tm-boot.js is the only script that can hear that loss under the CSP. Dropping it, about
    0.12 KB, leaves a blank page in exactly the case the workaround exists for.
- Next steps:
  - Try one savings pass over the pre-existing boot code for about 112 B with no behaviour change,
    in the spirit of D-543.
  - Failing that, the orchestrator makes an interim ruling and adds a SPEC-AMENDMENTS row
    "0024 §4.2". The row would raise the cap to 3.15 KB until the recovery reload is removed, then
    return it to 3 KB. The removal row PC-F249 should say so, so the level comes back down with the
    workaround.

**R1-4 (minor): the reload is not scoped to a page that a service worker controls.**
- The Chromium bug can only lose a script that the worker answers. When no worker controls the page,
  `check()` answers `disabled`: on a first visit before the worker claims the page, with service
  workers off by policy, or in Firefox private windows. In those cases `tmChunkFailure`
  (`tm-chunk-recovery.ts:119-127`) still reloads.
- Failure scenario: the server is unreachable while `navigator.onLine` is true (a VPN drop, a
  captive portal, a server restart).
  - A lazy or route chunk fails, and the document reloads to the browser's own error page.
  - Before, the user kept the in-app offline view with Try again, the shell, and the page's
    in-memory state. Unsaved changes stay guarded either way.
- The boot paths also skip the guards: `bootstrapTellma` and `tmRecoverStartScripts` have no
  `onLine` check, unlike the app's guard.
- This follows the ruling's literal signature ("no newer version to blame"), so it is minor.
- Suggested fix: decline the recovery on `disabled`, and note the scope in the one comment.
  - The recovery-reload e2e blocks the worker and depends on this path. It would need its chunks
    lost behind a live worker, or the scope kept and accepted under Deviations.
  - Either way, say in the comment and the SPEC-AMENDMENTS row whether non-worker pages reload.

**R1-5 (minor): spec references in TSDoc (PLAN §7.1 item 5).**
- `src/app/tm-chunk-recovery.ts:106-107`: `tmChunkFailure`'s TSDoc says "(spec 0024 §4.4)".
- `src/routes/tm-route-hosts.ts:98`: `TM_SETTLED_COMPONENTS`'s TSDoc says "(spec 0024 §4.4)".
- Both are exported, through `public-api.ts`'s ɵ exports and the token. Move each reference into an
  inline `//` comment, as the rest of the change does.

**R1-6 (minor): `openPanel`'s "still shows" check waits rather than checks.**
- Where: `distributions/acme/test/Tellma.Distro.Acme.E2E/support/entity.ts:178`,
  `await expect(shown).toBeVisible({ timeout: 0 })`.
- In Playwright, a timeout of 0 disables the timeout. In 1.61.1 the server's `ProgressController`
  sets no deadline for 0 after the one-shot check. So it is not a single check.
- Failure scenario: the content is gone two frames on while the button still reads open. The
  assertion then waits until `toPass` itself times out, instead of throwing at once so that `toPass`
  retries, which is what the helper's comment intends.
- Suggested fix: `expect(await shown.isVisible(), "the panel's content still shows").toBe(true)`.

**R1-7 (minor): one lazy site is neither wired nor listed as not wired.**
- Where: `client/projects/core/tellma-core/admin/src/users/tm-user-preferences-dialog.ts:385-393`.
- Its `import('@tellma/core/attention-pages')` still runs its own update check and shows `offline`.
- It is a dialog whose every change saves itself, so leaving it out may well be right, like the
  lazy picker. But "Not wired" in the notes omits it, so the coverage table reads as complete when
  it is not.
- Suggested fix: wire it with `ɵtmChunkFailure`, or list it under "Not wired" with the reason.

**R1-8 (minor): the unsaved-changes guard does not see a dashboard in edit mode.**
- The dashboard page is a details hatch that registers its own context, which becomes `current()`
  (`dashboards/src/tm-dashboard-page.ts:998-1017`). That context's state has `mode` but no `dirty`,
  and it has no `form`. So `#unsaved()` reads an edited, unsaved dashboard as clean.
- Failure scenario: while editing, the gallery or a widget or settings dialog chunk is lost. Those
  load on demand, the most likely lazy losses. The document then reloads.
- The edits survive only because the details host's drafts flush on `pagehide`. The ruling allows
  that, but the notes call the guard "conservative", meaning any dirty page refuses, and here it
  does not.
- Suggested fix: add `dirty: this.details.dirty()` (or the equivalent) to the dashboard context's
  state, or, better, read the leave checks the page registered. Otherwise correct deviation 5 to
  say that pages kept by drafts may reload.

**R1-9 (minor): the new reused-route unit test is known to time out under load.**
- Where: `client/projects/core/tellma-core/src/routes/tm-route-host.spec.ts:137` ("creates a reused
  route's page anew…").
- The notes' open risks say it still times out at "the first page shows" under heavy load, the one
  test whose rig replaces the test feature.
- Under D-011 a flake fails the PR tier, and the client unit suites run on both runners.
- Suggested fix: find what the rig waits on beyond the other route-host tests, such as a first real
  `import()` of the replaced feature's chunks, and settle it first. Or give the first page the same
  bound the cold-entry tests use. Only CI can settle whether it flakes there.

### Checked, no finding

- **The guards and the comment.**
  - Can it loop? No. The mark is written before the reload, and a refused write never reloads, so
    one mark caps all four kinds at one reload per 30 s per tab.
  - The update check runs first in every app path. `unreachable`, the update chunk itself lost,
    falls through to the reload.
  - The comment in `boot/tm-script-recovery.ts` has the purpose, mechanism, issue 587018903,
    commit bba627ef, 161.0.8213.0, the projected stable date, the 12-month rule with its telemetry
    condition, and the "every script lost" limit. It has no PC or decision ids and no plans/ paths.
  - No outdated-client case is masked: a reload of an old document without a worker fetches the
    new version.
- **The route host's synchronous path.**
  - `ɵwarmIn` matches `ɵenter`'s cold test.
  - `ɵready()` now returns `null` only when nothing needs loading, and the startup's `.then` and the
    async path's `await` accept it.
  - The routed tenant updates at `NavigationEnd`, before the host's effect runs, so the language
    check reads the new tenant.
  - The reuse guard `view !== 'page'` covers the entity effect and Try again, which reaches `load()`
    only from an error view.
  - `TmUrls.preload` fills the settled cache with the same loader the host reads.
- **The probes.**
  - The Enter probe lost only `test.fail()` and keeps `FEEDBACK_FRAME = 1`.
  - The return probe now forbids any skeleton frame and asserts rows in the page's first frame. That
    is stricter than both its PC-FB16 form and its form before.
  - No `@quarantine` tag was added or removed anywhere in the diff.
- **Budgets.**
  - corePrimaryFirstFrame 56.8 is the next 0.05 KB above the measured 56.76, as D-537 allows. That
    leaves about 41 B, enough for D-543's ±10 B hash noise.
  - `.` 58.35 is within D-031 and carries a budgetNotes entry with the savings taken. Acme
    initialJs stands at 245.38 to 245.39 against the 245.5 warn line, so a primary addition of more than
    about 0.1 KB will cross it.
- **PC-F165, PC-F223, PC-F174.**
  - The root cause holds: pc-f5 predates e3dfd805.
  - The warm-launch mapping holds. The :434 miss was timing, so its row keeps the quarantine under a
    second cause.
  - `#attach` answers only the last press made while the chunk loads, so the "no product issue"
    claim holds.
- **Process.** The commit holds only the 38 listed files: no reverted hunk, no stray file, no debug
  code, and the git-ignored screenshot folders are untracked. The self-reported
  `npx --no-install tsc` breaks the brief's no-npx rule, which is for the orchestrator to record. It
  left nothing in the tree.

### Responses

- R1-1: fixed. `ɵlanded` now runs when the reloaded document shows its page: the route host calls it from its first page's render callback, and the root's `NavigationEnd` calls it only when the leaf route has no route host. `#report` sends only a mark with `at < performance.timeOrigin`. New tests cover a mark from this document's own time, a reload this document starts, and the route host's `loaded: true` after render and `loaded: false` on a second loss. A lazy mark still reports the page showing, a stated limit.
- R1-2: fixed. Wiring tests now cover the boot branch (`tmMissingBoot`), the boot script's listener (boot-template), and all nine lazy sites plus the user-preferences dialog; the picker variants assert no reload. Two rounds of uncommitted mutations (`false`/removed calls at every site, the scope, timeOrigin, landed and dirty lines) failed every new or changed test (15 of 17 files, then 4 of 4), and restoring them left the tree byte-identical.
- R1-3: kept under the interim ruling D-556. The budget comment and README say the base returns to 3 KB when the workaround goes. A savings pass found no smaller re-expression. The script measures 3,224 B with English only (cap 3,225.6 B); fix 1's online and controller checks add 40 B.
- R1-4: fixed. `tmChunkFailure` passes a kind only on `none`, so `disabled` and `unreachable` keep the offline view (new unit tests). The boot and main paths go through `tmRecoverLostScript`, which reloads only when `navigator.onLine` and a service worker controls the page (new tests: offline, controller null, no serviceWorker). The e2e now runs behind a live worker, 10/10 at `--repeat-each 5`.
- R1-5: fixed. The spec references in `tmChunkFailure`'s and `TM_SETTLED_COMPONENTS`' TSDoc moved into inline comments.
- R1-6: fixed. `entity.ts` makes one `isVisible()` check, so a vanished panel throws at once and `toPass` presses again.
- R1-7: wired. The Notifications section's import goes through `ɵsettings()` and `ɵtmChunkFailure`, with a spec that asserts `reload(lost, 'lazy')` and the offline view.
- R1-8: fixed. The dashboard page's context reports `dirty: details.dirty()`, with an editor test (false, then true after a tile's Delete in edit mode). Deviation 5 is corrected.
- R1-9: fixed. The test awaits `TmEntities.load()` before its first navigation, so the replaced feature's first `import()` settles outside the timed wait. It passed in three parallel five-file runs.

## Integrate

Merged origin/platform-core cab40ec0, which carries PC-FB27 (9451c248) and PC-FB26 (c78b0a3b), into
pc/PC-FB25 as f2a58a8d.

- Conflicts: none.
  - The search and details changes leave the recovery's lazy sites as they were: the search host,
    the search state and the details controller still pass `false` in a picker and `'lazy'`
    otherwise.
  - The route hosts are untouched by either batch.
  - The core package.json keeps `.` at 58.45 beside PC-FB26's report-studio and studio-checks
    levels.
- One test fix: the user-preferences dialog's recovery test failed once in the touched-suite run.
  Its wait saw the route-error element a frame before the element's text. The test now waits for
  the offline text itself.
- Measured on the merged tree with an Acme Release build:

  | Budget | Measured | Level |
  | --- | --- | --- |
  | initialJs | 245.14 (251,020 B) | warn 245.5: not crossed, 372 B left |
  | corePrimaryFirstFrame | 56.86 | 56.9 |
  | searchRoute | 120.92 | 121 |
  | detailsRoute | 92.43 | 93 |
  | bootScript | 3.46 | 3.55 |

  size:check: `.` 58.42 against 58.45, report-studio 12.38 against 12.5, core-ui page-header 1.37
  against 1.39. No level was changed.
- Checks on the merged tree:
  - client lint, typecheck, typecheck:emitted;
  - lint:test, 614/614;
  - `pnpm run build`; api:check, with no report changes, so nothing to approve; size:check;
  - Acme Release build; Acme E2E lint and typecheck;
  - unit, core, 19 touched and merged spec files: 549/552 at first. The three failures were two
    4-second settle waits under load (settings page, dashboard page) and the dialog test above.
    Those 3 files then passed 77/77 twice, the second time with the fix;
  - unit, core-ui button, icon, icon-registry and page-header: 69/69; core-ui:test-csp, 4/4.
- E2E on chromium and chromium-ar, `--workers 1`, container SQL, `--retries 0`:
  - recovery-reload at `--repeat-each 2`: 4/4;
  - search-feedback, page-state-return, search-geometry and warm-launch at `--repeat-each 1`:
    100/100. The four studio title-row tests passed as their pinned `test.fail`s, and the
    `@quarantine` tests in warm-launch passed too.

