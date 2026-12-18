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
