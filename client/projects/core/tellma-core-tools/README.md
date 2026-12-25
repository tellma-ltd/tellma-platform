# @tellma/core-tools

Node build tooling for Tellma distributions: the `tellma-client` command and the ESLint,
stylelint, TypeScript and Vitest presets a distribution's client project extends. It is a Node ESM
package, built with `tsc -b` into `dist/`, and nothing in it ships to the browser.

| Export | Holds |
|---|---|
| bin `tellma-client` | The distribution build's command line: `emit`, `serve` and `build` (below). It exits 0 for success, 1 for a usage error, 2 for a build failure (a step that could not run) and 3 for a build problem (a check that found one). |
| `@tellma/core-tools/fonts` | Font preloading: `tmFontFragments(languages)`, `tmIsFontForFragments`, `tmBuiltFontUrls` and `tmInjectFontPreloads(browserDir, fragments)`, which the platform workspace's showcase build runs. `build` finds the font files with it and preloads Latin's text face alone; every other script's face loads with its locale pack, whose `styles.css` asks for it in a launch in the language (`tm-app:empty:lang(ar)::before` in `@tellma/locale-ar`) |
| `@tellma/core-tools/eslint` | The ESLint preset (default export), `tmEslintConfig(options)` to configure it, and the `tm` plugin (`tmEslintPlugin`) |
| `@tellma/core-tools/stylelint` | The stylelint preset (default export) and the `tm/allowed-breakpoints` plugin |
| `@tellma/core-tools/tsconfig.json` | The TypeScript preset: strict type checking and strict templates |
| `@tellma/core-tools/vitest` | The Vitest preset (default export) for the Angular unit-test builder, `tmVitestConfig(options)` to configure it, and its watchdog reporter, `TmVitestWatchdog` (below) |
| `@tellma/core-tools/lucide-icons` | Types only: the declaration of Lucide's per-icon modules (`lucide/dist/esm/icons/<name>.mjs`), which the `lucide` package does not type (below) |

## The ESLint rules

| Rule | Refuses |
|---|---|
| `tm/core-import-boundary` | Inside `@tellma/core`, a static import that leaves the entry-point graph or crosses entry points by a relative path (but for a spec's path to another entry point's `*.testing.util` rig); everywhere, an import below an entry point, and `@tellma/core/private` outside platform packages |
| `tm/no-raw-http` | `fetch`, `XMLHttpRequest` and Angular's `HttpClient`: every request goes through `TmApi` |
| `tm/no-web-storage` | `localStorage`, `sessionStorage`, `indexedDB` and `caches`: the platform's client store keeps data per user |
| `tm/lazy-layouts` | In `tmEntity`, `tmPage`, `tmFeature`, `tmWidget`, `tmOverride` and `tmCodedReport`, a layout member (`details`, `page`, `create`, `search`, `component`, `display`, `dialog`, `home`, `settingsEditor`, `panel`) or an entity's `lazy` part that is not an inline `() => import('…')` with a literal specifier, which may be cast (`(import('@tellma/core/x' as string) as Promise<M>)`, as the platform loads its own entry points); an entity's `details` may be an object whose `page` and `create` are checked instead, a `dialog` may call the platform's `tmShareDialog()` or `tmTransferDialog()`, whose loaders are lazy, a loader may be wrapped in `tmWithStrings`, which loads the strings of the platform features it shows beside it, the platform's stock declarations may call their own part loaders, and `icons` and `providers` are not entered |
| `tm/literal-declaration-keys` | A declaration key that is not a string literal |
| `tm/no-decimal-operators` | `+`, `+=`, `<`, `<=`, `>` and `>=` on a `TmDecimal` (type-aware) |
| `tm/telemetry-names` | A literal name passed to `TmTelemetry`'s `event` or `timing` that is not `<scope>.<area>.<event>` in at most 64 characters, or a `tm.` name outside the platform's areas; a literal `source` in the context passed to `TmTelemetry.error` other than `api`, `render` or `global`; a literal page action id (in an object literal with `id`, `labelKey` and `invoke`, or passed to `TmPageActions.invoke`) that is not two to five lowercase parts. With type information the receivers are known by type, else by name |

The preset also enables typescript-eslint's `restrict-plus-operands` at its strictest, so a decimal's
text is never added to a number; ESLint's `no-restricted-imports` against the `lucide` index and the
`@lucide/*` packages, whose message (`TM_LUCIDE_INDEX_MESSAGE`, the platform workspace's own) names the
per-icon form (below); the same rule and `no-restricted-syntax` against test code (`@tellma/core-testing`,
`@tellma/core-ui-testing` and any package's `testing` entry point), imported or loaded with `import()`,
in every file but specs and `*.testing.util.ts` (`TM_TEST_CODE_RESTRICTIONS`, which the platform workspace
sets on its feature packs too); and takes the distribution's slug as the component and directive selector
prefix: by default, the `prefix` of the one application in the nearest `angular.json`.

```js
// eslint.config.mjs
export { default } from '@tellma/core-tools/eslint';
```

```js
// stylelint.config.mjs
export { default } from '@tellma/core-tools/stylelint';
```

```json
// tsconfig.json
{ "extends": "@tellma/core-tools/tsconfig.json" }
```

## The Vitest preset

A distribution's unit tests run through Angular's unit-test builder, which reads the preset as its
runner configuration: the project's `vitest-base.config.mjs` re-exports it, and the test target in
`angular.json` names that file.

```js
// vitest-base.config.mjs
export { default } from '@tellma/core-tools/vitest';
```

```json
"test": { "builder": "@angular/build:unit-test", "options": { "runnerConfig": "vitest-base.config.mjs" } }
```

The preset names the reporters Vitest picks itself when none is named, since naming any would
drop them: the agent reporter under a coding agent (as `std-env`, Vitest's own detection, finds
one), else the default reporter, then on GitHub Actions the annotations reporter. After them comes
`TmVitestWatchdog`. The unit-test builder's own `reporters` option, or `ng test --reporters`,
replaces that whole list, the watchdog included.

Before each test the preset restores every spy made with `vi.spyOn` and every global and
environment variable stubbed with `vi.stubGlobal` or `vi.stubEnv` (Vitest's `restoreMocks`,
`unstubGlobals` and `unstubEnvs`). The builder runs a browser project's files one after another in
one page per worker (`isolate: false`), and Vitest's browser tester, unlike its Node runner,
restores nothing between files: a spy one file left on a prototype, such as a mocked
`HTMLAnchorElement.prototype.click`, would stay in force for the files that follow it in the same
page, and which files those are depends on how the run splits them between its workers. A spy or
stub that several tests share must therefore be made in `beforeEach`, not in `beforeAll` or at the
top of the file. The restore runs before the next test, not at the end of a file: a spy a file's
last test leaves behind is still live while the next file in the page is imported and runs its
`beforeAll` hooks. A spec therefore still restores a spy it makes on state the page shares, such as
a prototype or `URL`, at the end of the test that made it (`onTestFinished(() => spy.mockRestore())`
or a `finally`). `src/tm-unit-runner.spec.ts` in `@tellma/core`, and its copy in the reference
distribution's client, fail if the restore stops reaching their project.

After each test the preset takes focus out of the field the test left it in, and gives what that
starts a few tasks to land. Some fields act as focus leaves them, as an entity picker looks up the
text typed in it. The TestBed's reset removes the app's elements, and Chromium fires `focusout` on
a focused element being removed, so without this the field would act once its injector is gone:
Angular's NG0205, thrown outside any test, which fails the run though every test passes. The hook
runs before the reset the unit-test builder makes after every test, and after a spec's own
`afterEach` hooks. A spec therefore doesn't call `TestBed.resetTestingModule()` in one; a clean-up
that must follow the reset goes in the function `beforeEach` returns, which Vitest calls last. The
same two specs fail if the release stops reaching their project.

The browser server listens first on port 31315 (`TM_VITEST_BROWSER_PORT`), and moves on to the
next port when another run, in a parallel worktree say, holds it. Vitest's own default, 63315,
lies in Windows' default range of ephemeral ports, from which Windows reserves blocks for Hyper-V,
WSL and Docker, and a reserved port fails the run at once with `listen EACCES`: the server moves
on only from a port in use, not from a reserved one. 31315 lies below the default ephemeral ranges
of Windows, macOS and Linux. A machine whose range was moved lower, or with an administrator's
exclusion over it, sets the `TELLMA_VITEST_BROWSER_PORT` environment variable to a free port;
anything but a port number there fails the run with a message naming the variable.

Vitest's own limits fail a test or a hook that runs too long, inside the browser, and a browser
session that does not connect within a minute. Nothing bounds the other phases of a browser-mode
run: the browser server's start, the import of a test file into the tester frame, the clean-up
between files, or the close once the run is over. A run stuck in one of them prints nothing, and a
CI step cancelled at its limit leaves no trace of what it waited for.

The watchdog counts progress instead: a test file queued, collected, started or finished, a test
or a hook starting or finishing, the browser server becoming ready. After 5 minutes without any
(`stallMs`), or once the run is over, 2 minutes in which Vitest has not finished closing
(`exitMs`; not in watch mode, which keeps Vitest open on purpose), it writes a report to standard
error and ends the process with exit code 1. Once Vitest has closed, the watchdog disarms: the
process may go on to other work, as `ng test` over several projects builds and runs each in turn,
so a process that lingers after a clean close is left to the CI step's own limit. It stays off while the inspector is on (the builder's `--debug`),
since a debugger paused at a breakpoint makes no progress either. The report lists:

- the latest events with their times, and every test file, test and hook that started and has not
  finished, with how long it has waited, as the workers and pages reported them: a page sends its
  test events in batches, so when one of its frames does not answer, the report says the page may
  be running a test it could not report;
- for each browser project, how many sessions connected to the server, whether the browser is
  launching, launched or gone, and each session's page: its URL, each frame's `document.readyState`
  or that the frame did not answer within 5 seconds (its main thread is blocked), the requests it
  made that have not finished, and its latest errors and failed requests;
- the browser server's dependency optimizer: whether its scan still runs, and the dependencies it
  is still bundling;
- the kinds of Node handles keeping the process alive.

So a request the page still waits for points at the server, a frame that does not answer at the
page's own code, and a frame that answers with nothing open at a promise that never settles. The
page details come from Vitest's Playwright provider; another provider is reported by name only.

```js
// vitest-base.config.mjs: a two-minute stall limit
import { tmVitestConfig } from '@tellma/core-tools/vitest';

export default tmVitestConfig({ watchdog: { stallMs: 120_000 } });
```

## Icons, one module each

Import each Lucide icon from its own module, never from the `lucide` index. The index re-exports
every icon, so once a module the first frame loads imports it, every icon is reachable from the
first frame, and the bundler puts each icon a lazy chunk draws into a chunk the first frame loads.
The `lucide` package types only its index; a file that imports icons one module each names this
package's declaration of those modules once:

```ts
/// <reference types="@tellma/core-tools/lucide-icons" />
import HandCoins from 'lucide/dist/esm/icons/hand-coins.mjs';
```

Each module's default export is the icon's data, the value the index exports under the icon's
name, so it registers (`provideTellmaIcons`, a feature's `icons`) and draws (`<tm-icon [svg]>`) as
it is. The declaration resolves `lucide` from the project that references it. The ESLint preset
refuses an import of the index or of an `@lucide/*` package.

Lucide declares no `exports` map, so the per-icon paths are not its public API, and a later release
could move them. The platform's published packages therefore depend on one exact `lucide` version,
the one their per-icon imports were checked against, and a distribution resolves that version
through them.

## The `tellma-client` commands

The commands run in a distribution's client project, the folder holding its `package.json` (with
`"tellma": { "migrator": "<path of the Migrator project's folder>" }`), its `angular.json` (one
application on `@angular/build:application`, with `serviceWorker: false`, `outputHashing: all`, the
hidden source maps, `public/**` as assets, `generated/assets/**` copied to `tm-metadata/`, and
`generated/root/**` copied to the output root, the asset
`{ "glob": "**/*", "input": "generated/root", "output": "/" }`; the browser output is a subfolder of
the output folder, never the folder itself), its `src/index.html` (`<base href="/">` before any
element that loads a URL, so a deep link loads every file from the root, then `tm-boot.js` as the
first script) and `src/app.config.ts`, which exports `appConfig`.

| Command | Does |
|---|---|
| `emit [--configuration c] [--no-dotnet-build]` | Runs `dotnet run --project <Migrator> -- emit-client-assets <project>/generated`, which writes the client metadata, the string packs and the loaders module. |
| `serve [--port n]` | Runs the emit, exports the ASP.NET Core development certificate (once, as `<slug>.pem` and `<slug>.key` where ASP.NET Core's SPA templates keep it), then `ng serve` over HTTPS on `--port`, else `<SLUG>_CLIENT` from the worktree's `.dev-ports.local`, else 4200. Every path the server owns (the Core chunk's routing words, and its words under a tenant id) is proxied to `https://localhost:<SLUG>_WEB`, else 7052, websockets included. It first writes `tm-boot.js` and the default brand files to `generated/root/`, so the dev server serves them as the built app does (the overrides come from `public/brand/`), and defines the brand files' ratios for the app's code as `build` does. It measures the ratios once, as it starts: after adding, removing or replacing a file in `public/brand/`, restart `serve`, or the images keep the old file's box (`build` measures them on every run). No CSP and no service worker. Inside the platform's repository it first runs `assets:generate` (the token stylesheets and `@tellma/core`'s boot script template). The application needs a `serve` target on `@angular/build:dev-server`. |
| `build [--configuration c] [--no-dotnet-build]` | The production build and its checks, in the six steps below. Inside the platform's repository it first runs `assets:generate`, as `serve` does. |

`build` runs:

1. the emit; then the source checks: the config check (`src/app.config.ts` loaded through `tsx` in
   a Node process of its own, `@angular/compiler` first, and `tmCheckAppConfig` run against the
   emitted Core and Entities chunks and the string packs), the `index.html` rules, the manifest
   (members, PNG icon sizes, short names), the brand files and the budget notes; then it refreshes
   `generated/root/` as `serve` writes it, so no stale copy reaches the output, and runs
   `ng build --stats-json` with Angular's chunk optimizer on (`NG_BUILD_OPTIMIZE_CHUNKS=true`, on
   Rollup: `NG_BUILD_CHUNKS_ROLLDOWN=false`), which bundles esbuild's chunks again from the main
   entry so the first frame loads a few files rather than many. It then settles the optimizer's
   output (`src/output/chunk-names.ts`): it deletes the esbuild chunks no import reaches from
   `index.html` once no file of the output names them, checks that each chunk's imports in
   `stats.json` are exactly the chunks its text names, and renames every chunk the app loads to
   `<stem>-<hash>.js`, the hash eight characters of Crockford's base32 SHA-256, where Rollup's
   names carry a base64url hash and the main entry keeps the hash esbuild gave it before Rollup
   changed its bytes. A chunk outside an import cycle hashes its final bytes; one in a cycle (the
   lazy chunks import the main entry) hashes the whole cycle as seen from it, so a name always
   serves one content. Every reference follows: the chunks' import specifiers, `index.html`, the
   source maps' `file` and `stats.json`. The new hash has the old one's length, so no byte moves and
   the maps and the stats' byte counts stay exact. It passes `--define TM_BRAND_RATIOS=...`: each
   brand file's viewBox width over its height (such as `{"wordmark-on-dark":3.5384615384615383,...}`),
   which `@tellma/core/shell`'s frame writes on the root element as `--tm-brand-<name>`; every image
   of a brand file takes its width from its height times that ratio, so its box is final before the
   file loads and nothing beside it moves when it lands. A source problem stops the build before
   `ng build`;
2. copies the brand files (`public/brand/<name>` over `@tellma/core`'s `brand/<name>`), writes
   `tm-boot.js` from `@tellma/core`'s template and the string packs' boot strings, and adds
   `name_localized` and `short_name_localized` to the output manifest;
3. adds the preloads to the built `index.html`: Latin's text font (a locale package's
   stylesheet fetches its own script's, in a launch in its language), the Core chunk and the
   default language's string pack (`as="fetch"`), and the `/shell`
   and `/attention` chunks with their static imports (`modulepreload`), but none of the chunks
   those entry points load with `import()`, except the tenantless pages' chunk of `/shell` and
   its own static imports, which it prefetches (`rel="prefetch"`, outside the initial
   JavaScript), so a launch to `/tenants` or `/signed-out` fetches it beside `/shell`;
4. copies `ngsw-worker.js` and `safety-worker.js` from `@angular/service-worker`, writes
   `dist/<slug>/ngsw-config.json` (a `shell` group cached at install, an `on-demand` group of the
   chunks only the ECharts engine, the report studio or the support tools reach, with the manifest
   and icons, and navigation URLs that exclude every server path) and runs `ngsw-config`;
5. moves the hidden source maps to `dist/<slug>/sourcemaps/`;
6. runs the output checks: the budgets (printed as a table, gzip level 9 with Brotli beside), the
   hashed names, and the built `index.html`.

Each problem prints to standard error as one line, `<code> <key> <feature> - <message>`, where the
key is the declaration or file concerned and the feature its owner (the distribution's slug for its
own files). `label-missing` and `budget-warning` are warnings, which print and pass.

**Budgets.** `initialJs` (warn 230 KB, error 260 KB), `initialCss` (40), `searchRoute` (120.5,
raised from 110 for the search page's return and trees: 108.68 KB before, 112.38 after; then
for the entity actions service the details page's record actions use, which lands in the entity
code the route shares with the details route: 112.39 before, 113.00 after; then for the column
editor's host side in the search entry point's main chunk: 113.62 after; then to 114.5 for paging
a details record through search results, which moves the pager it shares with the details page's
paging chunk into a chunk of its own: 112.76 before, 113.65 after on Acme's build, 114.46 with the
column editor; then to 115 for the selection bar's deferred block and the leading group's swap in the
search entry point's main chunk: 114.62 on Acme's build and the fixture's; then to 116 for the
search page's picker mode, drill-through list mode and hatch in the search entry point's main
chunk, the picker page and the owner resolution being lazy chunks: 114.62 before, 115.67 after on Acme's
build, 115.86 on the tree merged with the stock users pages; then to 116.5 for the grid's
dependentEdits and delete plan, which every grid on the route carries: +0.30 KB on the linked
measures, 116.22 on Acme's build of the merged tree; then to 117 for the coded reports' route
joining the route table, whose lazy chunks split the shared chunks further: 116.50 before, 116.72
after on the fixture's build; then to 118.5 for the search page's design pass, with icons on New,
Export and Import, the page's own keys, the pager's width from its widest text, the tiles' inset
and the start-side option marker: 118.25 on the fixture's build, 117.81 to 119.12 on Acme's; then
to 119.5 for its second round, with columns that fill the grid until resized, the row tints, the
search grid without its cell range, the Filters button's corner count and the declared badge cells:
119.12 on the fixture's build, 120.04 on Acme's; then to 120 for that round's last fixes, with the
frozen row-end column, rows reaching the inline end, one rule per row, the filter buttons' dot and
the hover tint: 119.55 on the fixture's build; then to 120.5 for the search page's chunk-error
view, a chunk of its own that does not load shown in the rows' place with Try again: the search
entry point 31.45 to 31.99 KB, 120.11 on the fixture's build),
`detailsRoute` (90, raised from 82.5 for the details page's drafts, state restoration and
child-row link, an estimate from the entry point's +2.34 KB; then for the stock admin pages, whose
entry point shares the details code: 85.05 KB measured on Acme's build; then for paging through
search results, the picker's Create and Edit page and the page context: 84.36 before on CI, 85.86
after on a local Release build of Acme, 86.49 with the admin pages; then to 87 with the search
page's selection bar, whose new lazy chunks split the shared chunks further: 86.55 on Acme's build,
86.78 with the stock users pages; then for the page hatch, the compact header and the page action
bar's element: 88.83 on a local Release build of Acme; then for the record that follows its
entity's shape and the one list URL: 89.17 on a local Release build of Acme; then for the
human-testing fixes to the details page: 89.63 on the fixture's build), `echartsEngine` (200, approved by the product owner: the engine loads with the first chart drawn,
and measured 199.83 KB on the first build that reached it), the four interactions below
(`editableGrid` 165.5, `reportStudio` 106, `firstChart` 209, `dashboardEditor` 19),
`workerShell` (warn 1,536), `corePrimaryFirstFrame` (56, raised from 55 for the stock admin
pages' declarations: 55.07 KB measured on Acme's build; then for the Assignments page's
declaration joining the core feature: 55.58 on a local Release build of Acme; then to 56.5 for the
coded reports' route and the stored reports' declaration with the sharing dialogs' loaders: 56.06
on a local Release build of Acme; then to 56.6 for the users' declared state badges: 56.53 on a
local Release build of Acme; then to 56.8 for the recovery reload of a lost script and the route
host's synchronous path: 56.76 on a local Release build of Acme; then to 56.9 for that reload's
review, which scoped it to a page a worker controls and moved its report to the reloaded page:
56.85 on a local Release build of Acme; then lowered to 56 by the product owner once the stock
entity declarations' lazy parts had brought it down: 55.68 on a local Release build of Acme),
`codedReports` (16) and
`bootScript` (3.15 KB for the script with English, raised from 3 for the boot script's half of the
recovery reload, an interim level against the 3 KB spec 0024 sets that returns to 3 KB when the
recovery reload is removed; plus 0.4 KB per further string table).

A route's figure is what its first visit loads before it renders, beyond the initial set: the
static imports of the chunk its host loads with `import()` (`@tellma/core/search` or
`@tellma/core/details`), and of each of the distribution's own lazily loaded chunks that uses that
entry point, such as a details layout. A chunk the platform loads on use from there, such as an
entity's action dialog, is not on the route; its lazy line is its only figure. The same holds for a
settings tab's body, the target of an `import()` under a feature's `settingsTabs`: it uses the
details kit, but it is part of the settings page, not a details route. A layout that reuses the
admin pages' parts (`@tellma/core/admin`), such as a locale field, stays on the details route.

An interaction's figure is what it adds to a page that is already open: the static imports of the
chunks it loads, beyond the initial set and what the page has loaded.

| Budget | Starts from | Loads |
| --- | --- | --- |
| `editableGrid` | the details route | a child grid, its editors, its editing code and its on-demand parts |
| `reportStudio` | the reports route | the studio with its definition, preview and checks, on the details host |
| `firstChart` | a report's page showing no chart | the chart renderer and the ECharts engine |
| `dashboardEditor` | a dashboard's page | the dashboard editor |

The pages are the platform's own: a distribution's layouts on the details route are left out, so a
layout that loads a grid itself doesn't hide the grid's growth. A string table of another language
is left out too. A failure names the interaction and what grew since the platform's level was set:
an entry point's code, a chunk the entry point loads with `import()`, or another package's module.
The names are the same in an app built on the published packages and in this workspace, and carry no
hash:

```
budget-exceeded budget:dashboardEditor acme - 19.80 KB gzip is over the budget's error level of 19 KB. Grown since the platform's level was set: tellma-core/dashboards/tm-dashboard-editor 13.09 KB (+1.02).
```

Those weights are each budget's `baseline` in `src/checks/budgets.ts`, taken from Acme's Release
build; a level that changes takes new ones. A build that lacks one of an interaction's chunks,
because it was renamed or no longer loads on its own, reports `budget-unmeasurable`. So does one in
which an interaction's files load a platform chunk with `import()` that `INTERACTIONS` doesn't list
for it: code moved behind a new `import()` would otherwise leave the figure while the user still
downloads it. The message says to add the chunk to the interaction's `opens`, when it loads without
another action of the user's, or to its `later`, when it waits for one.

`corePrimaryFirstFrame` is the `@tellma/core` primary entry point's code on this app's first frame:
what its modules (the module it starts at and every module reached from it through relative
imports, whether from the built package or its sources) contribute to the initial JavaScript, cut
out of those files through their hidden source maps and compressed alone. Primary code the app
never uses is shaken out first, and primary code that loads with `import()` later is not on the
first frame, so the figure is a lower bound of the primary's own weight, not its cap: the
platform's `size:check` holds the whole entry point to its 58 KB cap, which the product owner sets,
and this line has a lower level of its own. A build in which no module is the primary's, no
initial file holds its code, or a file's source map disagrees with the stats' count of its primary
bytes (beyond 0.5% under or 1% over, plus 16 bytes) reports `budget-unmeasurable`; a file holding
primary code without a source map fails the build. The figure is cut through the maps, which Rollup
composes from esbuild's down to each source; the stats' count is the optimizer's estimate, each
esbuild chunk's rendered bytes split among its modules in proportion to what esbuild gave them, so
the band also bounds that estimate. Every other figure sums whole files. Every
lazily loaded chunk, a `@defer` block's or a route's, prints on a line of its own, whether or not a
budget covers it: `lazy:<module>`, its static imports beyond the initial set. The module is the one
the chunk starts at, or the largest it holds when the build merged it with others. The line has no level, because shared code can move from one chunk to another between builds; each platform
chunk's own code has a ceiling in its package (`"tellma".lazyChunkBudgetsInKb`), which the
platform's `size:check` holds. A distribution sets a level in `package.json`; a raise needs a note:

```json
{ "tellma": { "budgets": { "initialJs": { "error": 280, "note": "Why the raise is worth it." } } } }
```

`src/build/` holds the data both checks share: the rules of `index.html` (`TM_INDEX_HTML_RULES`)
and `tmRenderBootScript`, which renders `tm-boot.js` from the template by replacing its one
configuration marker with the checked boot configuration as JSON.

## Development

The specs sit beside the sources (`src/**/*.spec.ts`) and run with the client's `lint:test`; the
lint fixtures under `src/eslint/fixtures/` are miniature packages on disk. `fixtures/` holds a
minimal distribution client (`fixtures/app/`) and the data of a stand-in Migrator
(`fixtures/migrator/`): the command specs copy the app to `fixtures/run-<name>/` (gitignored),
answer the emit's `dotnet run` from that data, and `src/commands/build.fixture.spec.ts` runs one
real `ng build` of it, through every later step and the output checks. `lint:test` runs that spec
in a group of its own after every other spec file, so the build and the other specs' real
processes never compete for the machine. The lint rule specs, here and the workspace's own under
`client/tools/tests/`, build their ESLint `RuleTester` with `fixtures/rule-tester.ts`, which hands
it Vitest's `describe` and `it` so that each valid and invalid case runs as a test of its own.
`fixtures/source-maps.ts` writes source maps from plain runs of generated code, so the budget
specs state which source each byte came from.
The platform's own client workspace dogfoods every preset: its ESLint and stylelint configs
register this package's rules, its `tsconfig.json` extends the TypeScript preset, and every unit
test target names its `vitest-base.config.mjs`, which re-exports the Vitest preset.
