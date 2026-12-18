# PC-FB30: a lazy form for entity declarations, and the showcase's visual baselines

## Implementer notes

### PC-F168: design (written before the code)

**Measured first.** Acme Release build on base bf16fe74 (D-442): initialJs 245.14, searchRoute
120.93, detailsRoute 92.40, corePrimaryFirstFrame 56.86. Source-map attribution of the 14 initial
files (raw minified bytes / the module's text gzipped alone; all of it lands in `main`):

| Module | Raw | Gzip alone |
|---|---:|---:|
| core `src/admin/tm-admin-entities.ts` (users, roles, schedules, outgoing emails, exports, imports, access page) | 3,868 | 1,284 |
| core `src/attention/tm-attention-page-declarations.ts` (notifications, jobs, open page) | 2,494 | 879 |
| Acme `src/app/acme.feature.ts` (customers, sales invoices, centers override, page, tab, provider) | 1,511 | 695 |
| core `src/reports/tm-reports-declaration.ts` (reports, studio page) | 1,141 | 543 |
| core `src/dashboards/tm-dashboards-declaration.ts` | 864 | 464 |
| core `src/attention/tm-assignments-page-declaration.ts` | 657 | 377 |
| gl `src/tm-gl-feature.ts` | 403 | 296 |
| core `src/support/tm-support-requests-declaration.ts` | 347 | 271 |
| core `src/sharing/tm-sharing-dialogs.ts` (only the reports' and dashboards' actions use it) | 223 | 129 |

About 11.5 KB raw of declaration data. Of each `tmEntity` object, the launcher reads `section`,
`order`, `icon`, `synonymsKey` and `visibleWhen`, and the routes read `details` and `search`
before the Entities chunk loads (route matching through `TmEntities.ɵhasDetailsPage`, the URL
builder and its preloads, the owner's `visibleWhen`). Everything else (columns, orderBy, tile,
badges, filters, tabs, rowLink, pageActions, emptyKey, defaults, clone, validate, beforeSave,
actions with their `visible` rules and dialogs, picker, embeds, volatile, helpKey) is read only by
the lazy entry points (search, details, entity, entity-editing, admin), and they read it after
`TmEntities.load()`: the route host awaits it beside the page chunk (spec 0024 §4.4), the pickers
and the action runner await it, and the descriptors that carry the declaration exist only once it
settled. That is most of each object.

**The change.**

1. **API (additive, source-compatible).** `TmEntityDeclarationInput` gains one optional member,
   `lazy: () => Promise<TmEntityDeclaration | { default: TmEntityDeclaration }>`: it loads a
   `tmEntity` value of the same entity whose members join the declaration. So the lazy part is
   written with `tmEntity` itself and its literal paths are checked segment by segment as before.
   A declaration without `lazy` is unchanged. The launcher and route members (`section`, `order`,
   `icon`, `synonymsKey`, `visibleWhen`, `details`, `search`) stay in the eager part; a lazy part
   that sets one of them, names another entity, has a `lazy` of its own or fails to load is a new
   config problem, `invalid-lazy-declaration`.
2. **Merge.** The merge keeps each entity's parts in feature order (its declaration, then each
   override). The merged declaration in `TM_APP_DECLARATIONS.entities` holds the eager members,
   merged as before; when any part has `lazy`, its `lazy` is replaced by one that loads every
   part's lazy members in parallel and folds the parts in feature order, each part's eager members
   then its lazy ones, so a later feature's eager member still beats an earlier feature's lazy one.
   It resolves to the whole merged declaration, without `lazy`. The fold is a few lines in the
   primary, beside the merge.
3. **`TmEntities.load()`** loads the whole declarations beside the Entities chunk and the model
   chunk, and `TmEntities.declaration(name)` answers the whole declaration once the load settled
   (a signal, so a `computed` that read the eager one follows), the eager one before. The model's
   descriptors are built from the whole declarations. A failed part fails the load like a failed
   Entities chunk, and the next call tries again.
4. **Config check.** `tmCheckAppConfig` becomes async: it loads the parts through the merge's
   record, reports `invalid-lazy-declaration`, and runs `tmCheckEntityDeclaration` over the whole
   declarations, with each lazy member's origin the feature whose part set it last. The build's
   runner already runs in an async module and awaits it.
5. **The declarations move.** Every stock declaration keeps its launcher and route members in the
   primary and moves the rest into one lazy module per package: `@tellma/core`'s users, roles,
   schedules, outgoing emails, exports, imports, notifications, jobs, assignments, reports,
   dashboards and support requests into one chunk (one module that re-exports the per-area member
   files, so the files stay where their areas are); the GL centers' into one of the GL package;
   Acme's customers, sales invoices and centers override into one of Acme's. So the first entity
   route loads three small chunks beside the Entities chunk, all in the worker's shell group.

**Before the load.** `TmUrls.search` and `TmUrls.list` omit the default tab and columns from a
URL. Before the parts load they know only the eager members, so a query that names the default tab
or the default columns explicitly prints them. Such a URL opens the same page, which canonicalizes
it; every pre-load caller today passes no tab, a non-default one, or no columns, so the URLs do not
change.

**Not moved.** `details` and `search` stay eager because route matching and the route preloads
read them before any load; `visibleWhen` and the launcher members because the launcher's first
frame reads them. Nothing the first frame draws awaits a new chunk: the skeleton draws before the
route host's awaits, and the page was already created only after `TmEntities.load()`.

### PC-F168: what was built

The design above, with one change: a lazy part that sets `lazy` is reported as an eager member
(`reason: 'eager-member', member: 'lazy'`), not with a reason of its own.

**API and runtime** (`client/projects/core/tellma-core/`):
- `src/entity/tm-entity-declaration.ts`: `TmEntityDeclarationInput.lazy`, with TSDoc naming the
  members that stay eager.
- `src/declarations/tm-merge.ts`:
  - `ɵTmMergeResult.entityParts` keeps each entity's parts, feature by feature.
  - `wholeDeclaration(parts)` is the fold; `#result()` gives an entity with any lazy part a
    composed `lazy`.
  - `ɵtmLazyDeclaration(loaded)` unwraps a module's `default` (exported from `public-api.ts` for
    the config check).
- `src/entity/tm-entities.ts`:
  - `load()` adds `#loadWhole()` to its `Promise.all`;
  - `#whole` (a signal) holds the whole declarations;
  - `declaration(name)` reads them once loaded, and the eager ones before.

**Config check:**
- `config-check/src/tm-check-app-config.ts`:
  - `tmCheckAppConfig` is async;
  - `loadWholeEntities` loads each entity's parts through `Promise.allSettled` and folds them,
    with each member's origin;
  - `lazyMembers` validates a loaded part;
  - `checkEntities` checks the whole declarations;
  - `EAGER_ENTITY_MEMBERS` lists the members a lazy part may not set.
- `config-check/src/tm-config-problem.ts`: the code `invalid-lazy-declaration` and its four
  messages.
- `tellma-core-tools/src/checks/config-check-runner.ts` awaits the check.

**Lint:** `tm/lazy-layouts` now also requires an entity's `lazy` to be an inline
`() => import('…')` (with one optional `.then`), as the layout members are, so a part can never be
imported statically into the first frame. The rule's tests and the tools README are updated.

**The declarations:**

| Package | Eager (primary) | Lazy part |
|---|---|---|
| core | `src/admin/tm-admin-entities.ts`: section, order, icon, details | `src/admin/tm-admin-entity-parts.ts` (users, roles, schedules, outgoing emails, exports, imports) |
| core | `src/attention/tm-attention-page-declarations.ts`: Jobs' section, order, icon, details; Notifications nothing but `lazy` | `src/attention/tm-attention-entity-parts.ts` (with `inboxVerb`) |
| core | `src/attention/tm-assignments-page-declaration.ts`: nothing but `lazy` | same file |
| core | `src/reports/tm-reports-declaration.ts`: launcher members, `search`, `details` | `src/reports/tm-reports-part.ts` (columns, tabs, clone, actions with the sharing dialogs) |
| core | `src/dashboards/tm-dashboards-declaration.ts`: launcher members, `details` | `src/dashboards/tm-dashboards-part.ts` |
| core | `src/support/tm-support-requests-declaration.ts`: launcher members, `visibleWhen`, `details` | `src/support/tm-support-requests-part.ts` |
| core | | `src/declarations/tm-core-entity-parts.ts` re-exports the core parts, so they share one chunk |
| module-gl | `src/tm-gl-feature.ts`: section, order, icon, details | `src/tm-gl-center-part.ts` (default export: columns, orderBy, picker) |
| Acme | `src/app/acme.feature.ts`: launcher members, details | `src/app/acme.parts.ts` (customers' columns, tile, filters, validate; invoices' tabs and Close; the centers override's columns) |

**Docs:**
- ARCHITECTURE.md's merge-rule bullet now describes the lazy part and the fold.
- The module-gl and Acme client READMEs list the parts.

**Size budgets:**
- New `lazyChunkBudgetsInKb` lines: core `tm-core-entity-parts` 2.5 (born 2.06) and module-gl
  `tm-gl-center-part` 0.5 (born 0.16).
- `./config-check` rises from 4.5 to 5 under D-031 (4.33 → 4.89; the note names the feature and
  the savings taken).
- The budget notes record the new primary measures. No level was lowered.

### PC-F168: measures (Acme Release build, D-442; size:check)

| Line | Before (bf16fe74) | After | Level now |
|---|---:|---:|---:|
| Acme initialJs | 245.14 | **243.71** (-1.43) | warn 245.5 |
| corePrimaryFirstFrame | 56.86 | **55.60** (-1.26) | 56.9 |
| searchRoute | 120.93 | 120.92 | 121 |
| detailsRoute | 92.40 | 92.40 | 93 |
| workerShell | 1439.56 (273 files) | 1440.83 (276 files) | 1536 |
| size:check @tellma/core | 58.42 | **57.18** (-1.24) | 58.45 |
| size:check @tellma/core cap (gzip 9) | | 57.08 | 58.5 |
| size:check @tellma/module-gl | 0.49 | 0.47 | 0.5 |
| size:check @tellma/core/config-check | 4.33 | 4.89 | 5 (raised) |
| lazy: core parts chunk | | 2.10 (Acme) / 2.06 (size:check) | 2.5 (new) |
| lazy: GL part chunk | | 0.17 / 0.16 | 0.5 (new) |
| lazy: Acme parts chunk | | 0.49 | (Acme has no per-chunk lines) |

The "before" figures come from the base build (Acme) and from CI run 50280943978 on 4276fd6d
(size:check).

Source-map attribution of the initial files after the change (raw minified bytes / gzip alone):
- admin declarations 3,868 → 1,905;
- attention 2,494 → 517;
- Acme feature 1,511 → 914;
- reports 1,141 → 748;
- dashboards 864 → 326;
- assignments 657 → 98;
- GL feature 403 → 336;
- support 347 → 315.

The merge grew 6,388 → 6,981 (the fold) and the registry 2,661 → 2,852.

**Proposed lowered levels** (for the orchestrator; not applied, since a saving lowers no level by
itself):
- Acme initialJs warn 245.5 → 244 (243.71);
- corePrimaryFirstFrame 56.9 → 55.7 (55.60);
- @tellma/core 58.45 → 57.2 (57.18);
- @tellma/core cap 58.5 → 57.5.

The route lines do not move: the parts were never in the route closures, which count the route
host's import and the distribution's layouts.

### PC-F168: deviations

1. **Spec 0029 §3:** `tmEntity` gains an optional `lazy` member. This is additive: a declaration
   without it is unchanged, so 0029's API stays source-compatible.
2. **Spec 0029 §4.1:**
   - `TmEntities.declaration(name)` answers the whole declaration once `load()` settled, and the
     eager members before.
   - `TM_APP_DECLARATIONS.entities` holds the eager members, with a composed `lazy` that resolves
     to the whole declaration. It no longer holds every member.
3. **Spec 0024 §2.3:** the merge keeps each entity's parts, and the merged `lazy` folds them in
   feature order. An override's `lazy` composes with the earlier parts instead of replacing them.
4. **Spec 0024 §3.6 and Appendix A:**
   - `tmCheckAppConfig` returns a promise, and it calls the entities' `lazy` members, which the
     spec says it never calls.
   - The new problem code is `invalid-lazy-declaration`.
   - (fix1) The startup check §3.6 also describes is not built. Whoever builds it inherits two
     constraints: a development boot initializer cannot throw `TmConfigError` synchronously on
     the async result, and a check that loads the parts would fetch at boot the chunks this item
     moved out of the first frame. So `tmCheckAppConfig` takes a fifth argument,
     `{ skipLazyParts: true }`, which leaves the parts unloaded and checks the eager members
     only; the build keeps checking every part. Recorded under WATCHLIST 0024's §3.6 item.
5. **Spec 0024 §2.1:** `tm/lazy-layouts` also covers `lazy`.
6. **Spec 0032 §3 and §6 (with 0028 §10, 0034 §2.3, 0035 §12.1 and 0026 §12.5, whose
   declarations moved the same way):** the stock declarations are split into an eager part and a
   lazy part, where the spec's sketches show one object.

### PC-F168: open risks

- **The first frame of an entity route.**
  - The route host already awaited `TmEntities.load()` beside the page chunk (spec 0024 §4.4).
    That load now also fetches the parts' chunks (core 2.1 KB, GL 0.17, Acme 0.49 gzipped), in
    the same `Promise.all` as the Entities chunk and the model chunk, so no request waits on
    another.
  - All three are in the worker's shell group, so a warm launch reads them from the cache.
  - The skeleton draws before the awaits, as before.
  - Nothing the shell's own first frame or the launcher draws reads a lazy member.
  - This is still three more module fetches on that path. The warm-launch and search-feedback
    probes are the check, and they passed (see "Local checks").
- **TmUrls before the load.** `TmUrls.search`/`list` omit the default tab and columns, which before
  the load are the eager ones (none). A pre-load caller that names the default tab or the default
  columns explicitly gets a longer URL that opens the same page. No such caller exists today.
- **A distribution that moves `details` or `search` into a lazy part** gets
  `invalid-lazy-declaration` at build time. Without the check, its route would not exist until the
  load, which the router has already matched before.
- **The merge's `entities` map** no longer equals the declarations by identity. One spec (search
  resolve) read the eager map directly for a lazy member and now reads `TmEntities.declaration`.
  A consumer outside the tree that reads `TM_APP_DECLARATIONS.entities` for columns, actions and
  the like would see them missing. Inside the tree, only the launcher (eager members) and
  `TmEntities` read it.

### PC-F168: what reviewers should examine hardest

1. The fold order in `wholeDeclaration` (tm-merge.ts) and in `loadWholeEntities`
   (tm-check-app-config.ts): each part's eager members, then its lazy ones, feature by feature. Do
   the two agree on every member's winner and origin?
2. `TmEntities.load()`:
   - `#loadWhole()` injects `TM_APP_DECLARATIONS` inside `load()`. Is there a caller that can run
     `load()` before the Core metadata chunk has loaded (which would make the token fail for good)?
     The route host, display names, the zone check and the URL preloads all run after the first
     render.
   - A part that rejects fails the whole load, and the next call retries.
3. Whether every lazy member really is read only after `TmEntities.load()`. I checked the
   consumers of `entities.declaration()` and of `TM_APP_DECLARATIONS.entities`; the navigation
   reads only section, order, icon, synonymsKey and visibleWhen.
4. The e2e first-frame probes, against the risk above.

### PC-F188: the visual baselines

- Nightly run 50285510451 on pc/PC-FB30 (`visual-baselines` set) wrote the artifact. The run's
  client-e2e job passed.
- Its integration-windows and client-e2e-quarantine jobs failed. Neither touches the baselines,
  and neither ran this branch's change, since the dispatch was on the base commit.
- I downloaded the artifact into a new empty scratch folder: 24 PNGs,
  `report-visual.spec.ts-snapshots/{chart-<type>,pivot-<collapsed|expanded>}-<light|dark|rtl>-chromium-linux.png`.
- I opened chart-bar-light, chart-pie-dark and pivot-expanded-rtl: each is a plausible render (the
  bars with negative values in the warning tone, the patterned dark pie with its legend, the
  right-to-left pivot with its group rows).
- I copied them to `client/e2e/specs/report-visual.spec.ts-snapshots/`, Playwright's default
  snapshot folder for the spec (the config sets no `snapshotPathTemplate`). Git stores them as
  binary.
- I did not regenerate any locally.
- **Running the @visual specs here** (chromium, `--update-snapshots none` so that no Windows
  baseline is written):
  - 24 of 24 fail, as expected: each looks for `<name>-chromium-win32.png`, and the baselines are
    the Linux runner's `-chromium-linux.png`.
  - No file was written, and I did not update any baseline.
  - On CI's Linux runner they compare against these baselines.

### Local checks

| Check | Result |
|---|---|
| `pnpm run lint` | pass |
| `pnpm run typecheck` | pass |
| `pnpm run typecheck:emitted` | pass |
| `pnpm run lint:test` | 618/618 (lazy-layouts rule tests included) |
| `pnpm run build` | pass, 0 warnings |
| `pnpm run api:check` | drift in `core.api.md` (`lazy`) and `core.config-check.api.md` (async `tmCheckAppConfig`, the new code). I read the diff; both changes are intended, so I approved them |
| `pnpm run size:check` | pass, after adding the two lazy-chunk lines and raising `./config-check` (see measures) |
| `ng test core`, the touched specs (admin, attention, support, merge, declarations, entities, config-check, search resolve, report studio) | all pass |
| `ng test core`, full suite | 4954/4954 on the final tree (an earlier full run had 2 failures: the search-resolve spec, which read the eager map and is fixed, and a report-studio load timeout that passed alone) |
| `ng test module-gl` | 9/9 |
| Acme unit tests | 42/42 |
| Acme Release build | 0 errors, 0 warnings; measures above |
| Acme E2E lint and typecheck | pass (no Acme E2E file changed) |

**E2E**, run under D-515 with `--retries 0 --workers 1`, container SQL, the Release build served,
on chromium and chromium-ar:

- **warm-launch, search-feedback, entity-axe and centers** (the GL centers' search tree and details
  page: a stock entity with a lazy part, under Acme's lazy override), `--repeat-each 1`: 44 of 46.
  The two failures:
  - **centers:34** "opens as a tree of the sample centers", chromium, the run's first test, in a
    cold boot:
    - The tree grid was not visible within 5 s. The page watch shows the tree's chunks queued
      behind the service worker's first install.
    - This is the known borderline: DECISIONS records the tree at about 4.97 s on platform-core
      against the test's 5 s, and PC-FB26's review saw it fail the same way.
    - Run again with `--repeat-each 2`, it failed again only as the first cold test on chromium,
      and passed the other 7 times (chromium's second run, and both runs on chromium-ar).
    - My change adds three small module fetches to that cold path, in parallel with the model
      chunk. I cannot rule out a share of the margin, and I have no base measurement of this test.
  - **warm-launch:816**, the studio of a new report, title row, chromium-ar: "Expected to fail, but
    passed". It is a pinned known shift (Preview registering late) that did not occur this time. In
    the `--repeat-each 2` rerun, it failed as pinned 4 of 4.
- **The @visual specs**: as described under PC-F188.

## Review 1

Reviewed commit 60cb7046 against base bf16fe74 by reading the diff, the tests, the specs and the
implementer's logs in the orchestrator scratchpad. Per D-424 nothing was built or run. The pc/PC-FB30
CI runs for this commit (50302010322) and its base were skipped, so there is no CI run to cite.
Where a claim can only be settled by a run, the finding says so.

What was checked and holds (no finding):

- **Merge and override order.** `wholeDeclaration` (tm-merge.ts:174-190) and `loadWholeEntities`
  (tm-check-app-config.ts:396-424) fold the same way: feature order, each part's eager members then
  its lazy ones, every member replaced whole. That matches `#apply`, which is shallow too, so
  `picker` and `actions` stay "replaced whole". Cases written out, for features F1 before F2
  setting member M:
  - F1 eager, F2 eager: F2 wins, as before.
  - F1 eager, F2 lazy: F2 wins (after load).
  - F1 lazy, F2 eager: F2 wins. Before load the eager map shows F2's value too.
  - F1 lazy, F2 lazy: F2 wins.
  - The same part sets M eagerly and lazily: the lazy value wins, silently. For an eager-only
    member, the config check reports `invalid-lazy-declaration`.
  - Origins agree: the check records the last setter per member, the same rule as `merge.origin`.
    Its folds leave out an eager-only member a lazy part sets, while the runtime keeps it. That
    case is a build error, so the difference never ships.
  - A dangling or duplicate declaration never enters `#entityParts`. Entities are never removed
    from `#entities` (`hide` keeps declarations), so `#result`'s spread of `entities.get(name)!`
    is safe.
- **Readers of moved members.** Every reader of `columns`, `tabs`, `filters`, `orderBy`, `tile`,
  `badges`, `actions`, `picker`, `rowLink`, `pageActions`, `clone`, `validate`, `embeds`,
  `volatile` and `emptyKey` sits in `/search`, `/details`, `/entity`, `/entity-editing` or the
  search picker page. Each runs after `TmEntities.load()`, through `declaration()` or a model
  descriptor. The primary, `/shell`, `/attention`, `/attention-rows` and `/dashboards` read only
  `section`, `order`, `icon`, `synonymsKey`, `visibleWhen`, `details` and `search`. All of these
  stayed eager in every moved declaration. The model is built after `#whole` is set
  (tm-entities.ts:175-184), so no descriptor ever carries the eager declaration once loaded.
- **Before the Core metadata.** `#loadWhole()` injects `TM_APP_DECLARATIONS` inside `load()`. Every
  `load()` caller (route host, display names, zone check, URL preloads, pickers, the admin and
  dashboard pages) runs after the first render, and the boot loads the Core chunk before that. So
  the token cannot be poisoned, and `summary()` already needs the chunk at the same moment.
- **TmUrls before the load.** The only pre-load callers passing a tab pass a non-default one
  (`core.Job` `mine`, `core.Assignment` `by-me`). `list()` never prints `cols`. URLs do not change.
- **Lazy-part failure.** A rejected part rejects `load()`, which resets `#load` and retries on the
  next call, the same path as a failed Entities chunk. The route host passes the error to
  `tmChunkFailure`. A failed `import()` of a part is the same error class as the model chunk's, so
  the offline view, Try again and the guarded recovery reload apply unchanged.
- **First frame.** The skeleton still draws before the route host's awaits. The three part chunks
  join the `Promise.all` beside the Entities JSON and the model chunk (2.18 KB, against the core
  parts' 2.10), so they do not lengthen the critical path unless connections queue. On a cold
  first launch with the worker's first install filling the connection pool, three more requests
  may queue. That matches the implementer's page watch and cannot be settled without the CI run;
  D-557's ruling stands (the 5 s bound is not loosened). Nothing the shell or the launcher draws
  is behind a new chunk.
- **API change and deviations.** All six are necessary. Acme's own declarations were 695 B of the
  initial set, so a platform-internal form for the stock declarations alone would have left
  most of D-491's problem in place. The public `lazy` member is the minimal additive form. An
  async check is the price of checking lazy members at build time; the alternative (a sync check
  that skips them) would lose `unknown-path` and `unknown-action` on every moved member. See R1-3
  for one consequence the deviation list leaves out. The ARCHITECTURE.md edit describes the code
  accurately.
- **Measurements.** Checked against the logs: the Acme Release build (PC-FB30-acme-build2.log:
  initialJs 243.71, searchRoute 120.92, detailsRoute 92.40, workerShell 1440.83/276 files,
  corePrimaryFirstFrame 55.60, 0 warnings, "Checking the sources" passed) against the base
  (PC-FB30-baseline-build.keep.log: 245.14, 56.86). size:check (PC-FB30-size4.log): @tellma/core
  57.18, cap 57.08, tm-core-entity-parts 2.06, module-gl 0.47, tm-gl-center-part 0.16,
  ./config-check 4.89; "bundle-size gate OK". Each part is a one-file chunk in Acme (2.10, 0.17,
  0.49). ng test core 4954/4954 (PC-FB30-core-test2.log).
- **./config-check raise.** Justified under D-031. The entry point runs in Node at build time (the
  spec's development startup check is not built), so it reaches no user. +0.56 KB for about 90
  lines with four messages is plausible. It is this ceiling's first raise.
- **PC-F188.** All 24 names follow Playwright's default template for the `chromium` project on
  Linux (`specs/report-visual.spec.ts-snapshots/<arg>-chromium-linux.png`; the config sets no
  `snapshotPathTemplate`). There are 6 chart types and 2 pivot states, each in 3 looks. No
  `-win32` or other file was committed, and all 24 hashes differ. I opened chart-doughnut-dark,
  chart-bar-light, chart-bar-rtl, chart-column-rtl and pivot-collapsed-rtl. Each is a real render,
  and the RTL ones are unmirrored, as spec 0034 §7.6 asks. The renderers and the showcase are
  unchanged on platform-core since the dispatch's base. The nightly job that wrote them ran the
  comparison right after and passed, so they are stable run to run on that runner.

### Findings

**R1-1 (major): committing Linux-only baselines turns the @visual specs from skipped to 24
failures on every non-Linux machine.**
- Where: `client/e2e/specs/report-visual.spec.ts:49-58` (`needBaseline`), together with the 24 new
  `*-chromium-linux.png` files.
- `needBaseline` skips only while the snapshot folder is empty. Once the folder holds any file,
  Playwright looks for `<name>-chromium-win32.png` on Windows (or `-darwin` on macOS), finds none,
  and fails. The implementer's own run shows it (PC-FB30-visual.log: "A snapshot doesn't exist at
  …-chromium-win32.png", 24 of 24).
- Failure scenario: a developer or agent on Windows runs the showcase suite as the config tells
  them to (`pnpm run e2e`, which passes no grep), or the nightly-tier invocation (`--grep
  "@nightly|@cross-engine|@perf|@visual"`). They get 24 red tests that no change of theirs caused,
  and that no baseline can fix (the file says baselines are never generated on a developer's
  machine). CI is unaffected: the PR tier excludes @visual, and the nightly runs on Linux. This
  breaks AGENTS.md's "build and run on both Windows and Linux" and PLAN §7.1 item 5.
- Suggested fix: in `needBaseline`, also skip, when not updating, if `process.platform !==
  'linux'`, with a message that the baselines are the Linux runner's. Keep the empty-folder rule.
  Run the @visual specs on Windows once to see 24 skipped.

**R1-2 (minor): `ɵtmLazyDeclaration` throws on `null` or a primitive, so the config check's guard
for that case cannot be reached.**
- Where: `client/projects/core/tellma-core/src/declarations/tm-merge.ts:160-163`; its caller
  `config-check/src/tm-check-app-config.ts:364-365`.
- `'default' in value` throws a `TypeError` when `value` is `null`, a string or a number. In
  `loadWholeEntities` it is called inside `parts.forEach`, outside `allSettled`. The exception
  therefore escapes `tmCheckAppConfig`. The runner then answers `failure: "src/app.config.ts could
  not be loaded: TypeError: Cannot use 'in' operator…"`, not `invalid-lazy-declaration`
  (`not-a-declaration`). The guard `typeof part !== 'object' || part === null` on the next line
  never sees those values.
- Failure scenario: a JavaScript-authored or `as never` loader resolves to `null`, for example a
  module whose part export is `null` behind a `.then`. The build then fails with a misleading
  "could not be loaded" message rather than naming the entity and the feature. At runtime the
  same `TypeError` fails `TmEntities.load()`, and so every entity route. (`undefined` is handled:
  it reaches the guard and is reported.)
- Tests: the `not-a-declaration` case is tested only with an object (`{ columns: ['Code'] }`).
- Suggested fix: `return typeof value === 'object' && value !== null && 'default' in value ? … :
  value;`. Add `Promise.resolve(null)` and `Promise.resolve('x')` cases to the
  `invalid-lazy-declaration` test.

**R1-3 (minor): deviation 4 leaves out what an async check that loads every lazy part means for
0024 §3.6's startup check.**
- Where: `config-check/src/tm-check-app-config.ts:521-526` and the commit's deviation 4.
- 0024 §3.6 also runs `tmCheckAppConfig` "at startup" (development: the boot initializer throws
  `TmConfigError`; production: `tm.config.problem` per problem). That path is not built yet (WATCHLIST
  0024, the open §3.6 vs §3.3/§4.3 item). With this change, whoever builds it inherits two
  constraints. An initializer cannot throw synchronously on an async result. And the check now
  fetches every entity's lazy part, so a production startup check would load at boot exactly the
  chunks this item moved out of the first frame.
- Failure scenario: the startup-check checkpoint wires the check as the spec reads, and silently
  undoes PC-F168's saving in production, or blocks boot on the parts.
- Suggested fix: add this to deviation 4 and to the WATCHLIST 0024 startup-check item, so that the
  spec amendment covers it. Optionally, give `tmCheckAppConfig` a way to skip the lazy parts (an
  option, or a separate entity pass) for a startup caller.

**R1-4 (minor): `TmAppDeclarations.entities` still documents the whole declarations.**
- Where: `client/projects/core/tellma-core/src/app/tm-app-declarations.ts:24-25`, and its example at
  `:56-60` (`declarations.entities.get('acme.Customer')`).
- The token is public. After this change its `entities` holds, for any entity with a lazy part,
  only the eager members and a composed `lazy` (deviation 2). The TSDoc still says "The declared
  entities, by name". `TmEntityDeclaration`'s TSDoc was updated, but this member was not.
- Failure scenario: a distribution reads `inject(TM_APP_DECLARATIONS).entities.get('gl.Center')
  ?.['columns']`, as the example invites, and gets `undefined` (the GL centers' columns are now
  lazy). Nothing fails: its page just loses the columns.
- Suggested fix: say in the member's TSDoc that an entity with a lazy part holds its eager members
  and a `lazy` that loads the whole declaration. Point whole-declaration readers to
  `TmEntities.declaration()` after `TmEntities.load()`, and change the example to read a
  launcher member.

**R1-5 (minor): tests leave out the registry's retry after a failed part, and the e2e selection
leaves out specs that cover the changed path.**
- Unit: "A failed part fails the load like a failed Entities chunk, and the next call tries again"
  (implementer notes; `tm-entities.ts:161-193`) has no `TmEntities` test. `tm-merge.spec.ts` checks
  only that the composed `lazy` rejects. Two regressions would pass the suite: `#whole` set from a
  partial result, or `#load` not reset when only `#loadWhole()` rejects. Suggested: a
  `tm-entities.spec.ts` case whose override's `lazy` rejects once and then resolves. Assert that
  the first `load()` rejects with `loaded()` false and `declaration()` still eager, and that the
  second resolves with the whole declaration.
- Local checks (PLAN §7.1 item 4): the commit lists neither `docs:build` (TSDoc changed, with a new
  `@example` and `{@link TmEntities.load}`) nor `tokens:check`, which is moot here. Of the Chromium
  e2e specs covering the touched code, four ran. These, which bear directly on this change, did not:
  - `entities-load.spec.ts`: "with every server request held, the page renders its column headers
    and filter buttons". The headers and the credit filter now come from a lazy part.
  - `search-page.spec.ts`: the customers' tiles and credit filter, now lazy.
  - `outgoing-emails.spec.ts` (the attention filter) and `users.spec.ts` (Invite and Issue
    credentials, shown by their `visible` rules): all now in lazy parts.
  The CI PR tier will run them at integration.
- Suggested fix: run `docs:build` and those Chromium specs in the fix round, or cite them from the
  integration CI run.

### Responses

- R1-1: fixed. `needBaseline` also skips, when not updating, on any platform but Linux, with the reason in a comment; the empty-folder rule stays. On Windows, `pnpm run e2e --grep @visual` gave chromium 24 skipped, 0 failed (the firefox, webkit and touch groups then exit 1 with "No tests found", as on the base; the nightly invocation passes `--pass-with-no-tests`).
- R1-2: fixed. `ɵtmLazyDeclaration` reads `default` only from a non-null object and returns `unknown`; the check reports `not-a-declaration` and the runtime fold skips a non-object. Tests: `null`, `'x'` and `7` in the check's `invalid-lazy-declaration` test, and `null`/`'x'` in a merge test.
- R1-3: fixed. Deviation 4 now states the async and part-loading consequences for 0024 §3.6's unbuilt startup check; `tmCheckAppConfig` takes a fifth argument `{ skipLazyParts: true }` that calls no `lazy` and checks the eager members only (test added; API report approved); recorded under WATCHLIST 0024's §3.6 item; core README updated.
- R1-4: fixed. `TmAppDeclarations.entities`'s TSDoc says an entity with a lazy part holds its eager members and a `lazy` here, and points to `TmEntities.declaration()` after `TmEntities.load()`; the token's example reads `section`.
- R1-5: fixed. New `TmEntities` test: a part rejects once (load rejects, `loaded()` false, declaration eager), then the next `load()` resolves with the whole declaration. `docs:build` OK. Acme Release rebuilt (initialJs 243.71, corePrimaryFirstFrame 55.60, 0 warnings); entities-load, search-page, outgoing-emails and users on chromium and chromium-ar 40/40 (--retries 0, --workers 1); centers:34 as the first test, chromium, --repeat-each 5: 5/5 (6.2, 5.6, 5.0, 5.5, 4.9 s per test; the test logs no tree time). Also: lint, typecheck, build, api:check (approved), size:check OK (@tellma/core 57.10, ./config-check 4.92 of 5), ng test core 4956/4957 with one timing failure in tm-search-host (bar minimum time, under the parallel build) that passed 148/148 rerun alone.

## Integrate

Follower behind PC-FB29 (D-552). Merged origin/platform-core c25b1ad78587928eb778b823a2d0e15da1bc96de
(d3822c9c) and then origin/pc/PC-FB29 4923b68ce277070fe553a605602267f569744b41 (bc9ce294). Both merges
were clean, with no textual conflicts. Checked for semantic overlap with lazy declarations: the only
client library change on the other side is the permission picker's group `key`
(tm-permission-editors.ts, tm-role-permissions.ts), which reads no entity declaration. The Acme
client gains `echarts` as a dependency (lockfile already up to date, `pnpm install --frozen-lockfile`
a no-op). No budget, README, warm-launch.spec or ci.yml line needed reconciling.

Checks on the merged tree:

| Check | Result |
|---|---|
| lint, typecheck, typecheck:emitted | pass |
| lint:test | 618/618 |
| build, api:check | pass (no drift) |
| size:check | OK: @tellma/core 57.10, tm-core-entity-parts 2.06, ./config-check 4.92, tm-gl-center-part 0.16 |
| ng test core: entity, declarations, config-check, admin roles, routes (route host) | 17 files, 358/358 |
| Acme Release build | initialJs 243.70, corePrimaryFirstFrame 55.60, searchRoute 120.92, detailsRoute 92.41, workerShell 1440.95 (276 files), 0 warnings |
| Acme E2E lint, typecheck | pass |
| e2e chromium + chromium-ar (--retries 0 --workers 1): entities-load, search-page, admin-keyboard :281, recovery-reload | 18/18 |
| e2e chromium: warm launch, report pages | 4/4 |
| e2e chromium: centers:34 first, --repeat-each 3 | 1/3 |

centers:34: repetitions 1 and 2 failed at `expect(grid).toBeVisible()` (5 s). Each repetition is a
cold boot with the worker's first install.
- In repetition 1 the column headers (from the lazy part) had drawn. Seven chunks were requested at
  2.9-3.6 s and were still unanswered at 7.4 s while the worker installed. Among them were the search
  page's tree-grid chunks (tm-search-tree-part, tm-search-tree-grid, tm-tree-grid). None of the seven
  is an entity-part chunk.
- In repetition 2 the tree with ACME had drawn by the page watch at 6.67 s, just past the bound.
The client bytes are those the fix1 run tested (5/5, 4.9-6.2 s), so this is the D-557 cold-start
borderline. It does not settle whether the parts' fetches eat into the margin.
