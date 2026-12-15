# PC-HT02: Human testing fixes 02

## Review 1

Reviewed 1393bf88..ce1e3032 (branch pc/human-testing-02, 14 commits: 85d73e4d through ce1e3032, with the two platform-core merges), HEAD ce1e3032. Ahmad's change log is the intended design and is not re-litigated; the spec departures it names are not findings. The review file had no "## Implementer notes" section.

I read the change log; D-488 and D-451 in DECISIONS.md; spec 0010 §C.2, §C.3, §C.7 and §C.14; spec 0027 §5.1, §10 and §11.2; spec 0029 §2; spec 0030 §3.2, §8, §12, §13.2 and §17; spec 0032's Users declaration; PLAN §6 and §7; WATCHLIST ## 0010-C, ## 0027 and ## 0030; and ARCHITECTURE.md's `@tellma/core` row.

What I ran:
- No builds, test suites or e2e (D-424).
- CI run 49623181394 on ce1e3032, read only: every job is green. The touched unit specs ran in `client` and `client-windows` (column filter 21, shortcuts dialog 6, popover 26, reorder list 23, among others). The new `grid-gutter` e2e ran in LTR and RTL in `client`. The Acme size table in `acme-client` reads initialJs 245.27 (warn 245, budget-warning), searchRoute 120.68 (121), detailsRoute 92.52 (93) and corePrimaryFirstFrame 56.54 (56.6).
- For the base, nightly run 49351077461 on 1393bf88 reads Acme initialJs 244.70 (13 files) and searchRoute 117.80.

What I checked and found sound:
- **Gutter slack.** The resize observer sees a scrollbar arrive or leave as a content-box change. Restoring `overflow-y` in the same callback leaves the size it observed, so it does not loop. The slack track and the row-end cell's `padding-inline` mirror in RTL.
- **Overlay focus drop.** The roving-focus effect, the popover's new focus-out guard and the reorder list's `restoreFocus` agree with one another. Each holds only while the element is still connected, and each has a test that fails without it.
- **CSS cascade.** The readonly row, cell and check-cell backgrounds, the hover rule, and the checked and keyed tints resolve in the intended order. In forced colours, the checked row's `SelectedItem` still wins, because the keyed tint sits under `not (forced-colors: active)`. The no-range rules only drop `background-image` and `box-shadow`, so forced colours keep the range's own `SelectedItem`, `Highlight` and outline rules.
- **Focus rings.** Every new ring keeps a transparent real outline (app bar, history, bell and tray, pinned chips and buttons, menu rows, home rows, View all, the Manage pins disclosure). The inset variants on clipped items put the ring at the edge with the gap inside it. Below sm, Menu now gets the bar's ring, because `.tm-app-bar__group :focus-visible { outline: none; box-shadow: none }` stays inside the ≥ sm query.
- **Page names and recents.** `ɵtmPageNames` reads its signals inside the callers' computeds, so labels follow the language. `isCreate` filters both the count and the stored list. The new entry point is registered in `TM_CORE_ENTRY_POINTS` as shared, given a budget, and excluded from the goldens.
- **Library budget notes.** Every raised library ceiling has a note: `./grid`, `./menu`, `./pager`, `./reorder-list`, `./tiles`, `./column-filter`, `./search`, `./page-names` and the primary cap. So do the lazy chunks (tm-session-panels 6.25, tm-search-tiles 3.5, tm-manage-pins-dialog 6.5) and the platform's searchRoute 120 and corePrimaryFirstFrame 56.6.
- **Acme budgets moved.** Acme's Release lines moved: searchRoute 118 → 121 and detailsRoute 92.5 → 93, each with a dated note naming the product owner. initialJs did not move (see R1-3).
- **Reduced motion.** The loading bar's pulse is fully reverted: no progress, motion-battery or `REDUCED_MOTION_ALLOWED` change remains in the diff.

### Findings

**R1-1 (major): A multi-picker in tiles view no longer shows what is picked.**
- **Where.** `search/src/tm-search-host.ts:774` binds `[selectable]="false"` on `tm-search-tiles` for every mode, the picker included. `tm-tiles.ts:687` then drops the selection entirely (`const selected = this.selectable() ? this.selectedIds() : null`). So no tile gets `tm-tiles__item--selected` or `aria-selected`, and tree tiles inherit the same flag through `page.selectable()`.
- **Scenario.** On a phone, a multi-picker field's Advanced search opens in tiles, the default view below md (spec 0030 §3.2). Its field ids are seeded as the selection (`#attach`), and tapping a tile toggles it in or out (`#activate`). None of this shows on the tiles. Only Done's count changes.
- **Effect.** A screen reader announces no state either. Spec 0030 §17's table says the multiple-choice page shows "checkboxes over a selection seeded with the field's ids, which show checked". The change log scopes the decision to "the search page's tiles", so the picker is not covered by it.
- **Fix.** Keep the checks for the picker: `[selectable]="mode === 'picker' && selectable"`.
- **Test.** In the picker page spec, open a multi-picker in tiles at xs and assert that a seeded id's tile carries `aria-selected="true"` and that activating another tile marks it.

**R1-2 (major): An invalid number in an applied column filter enables Apply, and Apply clears the filter.**
- **Where.** `column-filter/src/tm-column-filter.ts:416`. `#empty` counts `undefined` as empty, but `typed()` (line 519) returns `undefined` for text that does not parse (`null` is the empty field). `applicable` (line 434) is therefore true whenever the applied operator's lone number input holds invalid text. `submit` then emits `filterValue()`, which is `null`: Clear.
- **Scenario.** Amount carries `ge:100`. The user edits it to "100x", or pastes "1,2,3" in a locale where that does not parse. The field shows invalid, yet Apply is enabled, and Enter or Apply silently removes the filter.
- **Effect.** Before this change, Apply stayed disabled while the input was invalid.
- **Fix.** Treat only real emptiness as empty: `value === null || value === ''`. Check whether a date's invalid draft maps to `null` or `undefined` and treat it alike.
- **Test.** Add a case beside the new "applies as Clear" test: an applied number filter with invalid text keeps Apply disabled and emits nothing on submit.

**R1-3 (major, needs Ahmad's ruling): Acme initialJs crosses its 245 KB warn line through real first-frame growth.**
- **Where.** `distributions/acme/src/Tellma.Distro.Acme.Client/package.json`, initialJs, warn 245.
- **Measure.** CI 49623181394 measures 245.27 KB (14 files), with `budget-warning budget:initialJs acme`. The base nightly measured 244.70 KB (13 files) on 1393bf88.
- **Cause.** The +0.57 KB is new initial code, not a hash move: the `/page-names` chunk on the shell's first frame, the declaration's `badges` with the user state tones in the primary, and the localization's `ɵhas` check.
- **The rule.** D-451 says a change that adds code to the initial set must find matching savings, or stop and report, and that the warn line moves only on the product owner's word.
- **Effect.** The change log records Ahmad's raises for searchRoute, detailsRoute, corePrimaryFirstFrame and the fixture's initialJs, but none for Acme's initialJs. It also states the local figure as 245.08.
- **Fix.** Either find about 0.3 KB in the first frame, or record Ahmad's ruling and raise the warn line with a note, as the fixture's 243.5 → 244 was.

**R1-4 (minor): The scrollbar width is cached as 0 when the grid first measures while hidden.**
- **Where.** `grid/internal/grid-core.ts:5808-5821`. The effect calls `fitGutterSlack` before it starts observing. `scrollbarSize` caches its result per `devicePixelRatio` whatever it measured.
- **Scenario.** A grid whose scroller has no box when its effects first run reads `clientWidth` as 0 with the bar both forced off and on, and caches `size: 0`. Examples are a grid in a `preserveContent` tab or card body that renders `hidden`, or any `display: none` ancestor.
- **Effect.** Once the grid is shown, at the same zoom, every later resize observation returns the cached 0. The slack stays 0, and the columns jump again as the scrollbar comes and goes, which is the bug this round fixed.
- **Fix.** Do not cache when the scroller has no layout box, for example when `scroller.offsetWidth === 0` or `!scroller.checkVisibility()`: return 0 without storing it, so the next observation measures again.

**R1-5 (minor): The page-level keys also act on the results behind an open modal.**
- **Where.** `search/src/tm-search-host.ts:2398` (`pageKey`, on `document:keydown`). It acts whenever the event's target is `<body>`, `main` or a `[tmPageTitle]`, and checks nothing about overlays.
- **Scenario.** A dialog over the search page loses its focused element to `<body>`, for example because a render removes it. An Enter pressed in the dialog then opens the page's highlighted row and navigates away under the dialog. The arrows move a highlight the user cannot see.
- **Effect.** The change log scopes these keys to "focus on the page itself", which a modal over the page is not.
- **Fix.** Return early while a modal overlay is open, for example when `this.#document.querySelector('.cdk-overlay-container [aria-modal="true"]') !== null`.

**R1-6 (minor): Several new behaviours have no test that fails when they break.**
- **The page keys.** Nothing tests `pageKey`: arrows, PageUp/PageDown and Enter, with Mod, from the title, `main` and the body, and inert in a picker.
- **The keyed classes.** Nothing tests `focusMoved`'s `keyed()` driving `tm-grid--keyed` and `tm-tiles--keyed`.
- **Left and Right.** Nothing tests `TmGridDriver`'s ArrowLeft and ArrowRight (empty input only, mirrored in RTL), or `TmTiles.stepActiveRow`.
- **The tiles' inset.** Nothing tests `--tm-tiles-inset` in the lattice width, the window offset or reveal.
- **No range.** Nothing tests `tm-grid--no-range` (no active-cell ring and no range fill, while a copy still copies the range).
- **Reset to default.** The column editor's Reset to default calling `resetWidths()` is untested; only `ɵTmGridColumnResize.reset()` is.
- **The modal footer gap.** Nothing tests the gap above a modal's footer.
- **Fix.** Add unit tests at the seams the changes introduce. The search host spec and the grid driver spec already have rigs for most of these. The CSS-only items (no-range, the footer gap) can assert computed styles in the existing browser-mode specs.

**R1-7 (minor): The change log misses or mis-cites some spec departures.**

Departures it does not flag:
- **Export menu.** Spec 0030 §13.2's Export menu lists "Import template". The menu now drops it (`tm-search-transfer.ts`, `menu: false`).
- **Selection bar.** Spec 0030 §12.2's selection bar has "Clear selection (an X)". It is now an icon with a "Cancel" label, named "Cancel selection".
- **Users' columns.** Spec 0032's Users declaration lists `columns: ['Image', 'Name', 'Email', 'Kind', 'State', 'IsActive']`. `Image` is dropped.
- **Declaration input.** Spec 0029 §2's declaration input (`orderBy?`, `tile?`, `filters?`) has no `badges` member. The change log names only ARCHITECTURE.md for it.

Citations that need correcting:
- **Hover preview.** It is spec 0010 §C.3 ("Hover previews the next direction faintly"), not spec 0013.
- **Thumbnail size.** No spec, 0016 included, fixes the grid thumbnail at 32 px; it was a code constant.

**Fix.** Carry these into the D-entry that records this round's deviations, as D-488 did for round 1.

**R1-8 (minor): ARCHITECTURE.md describes the old behaviour (PLAN §7.1 item 6).**
- **Where.** The `@tellma/core` row (line 874).
  - Export is "a menu of the grid as shown, the selection and the import template".
  - The selection bar holds "Clear selection".
  - `/page-names` is missing from the shared entry points it lists (`/search-normalize`, `/import-result`, `/error-paths`, `/attention-rows`).
- **Also missing.** Nothing in the document mentions the `badges` declaration member or the `search.<entity>.import` preference.
- **Fix.** Update the row, or flag the misalignment to Ahmad as AGENTS.md asks.

**R1-9 (minor): Two budget notes still cite the loading bar's pulse, which c4ad2b7e reverted.**
- **Where.** `tellma-core-tools/src/checks/budgets.ts:179` (searchRoute, 118.5 entry) and the Acme `searchRoute` note in `distributions/acme/src/Tellma.Distro.Acme.Client/package.json:23`. Both list "the loading bar's pulse under reduced motion" among the bytes. The code no longer has it.
- **Fix.** Under D-031 the note records what the bytes are: amend both entries to say the pulse was later reverted.

**R1-10 (minor): An orphaned comment in the shell's public API.**
- **Where.** `shell/public-api.ts:30` reads "The names pins and recently visited pages show for the platform's pages; not for app code." No export follows it. The names moved to `@tellma/core/page-names`, so the comment now sits above the launcher surface's own comment and misdescribes it.
- **Fix.** Delete the line.

### Responses

R1-1: fixed in fix1. The search host binds `[selectable]="mode === 'picker' && selectable"` on the tiles and their `(selectedIdsChange)` again, so a multi-picker's tiles show their checkboxes over the seeded selection; the search page's tiles still show none. The tiles' `selectable` TSDoc says so.
- New test: the picker page spec "shows a multi-picker's selection on its tiles...". A field id seeds the selection; its tile carries `aria-selected="true"` and the selected class, a tile's activation toggles it in, its check toggles another out, and Done counts each. With `[selectable]="false"` back, it fails.

R1-2: fixed in fix1. `#empty` counts only `null` and `''` as empty, so a number's unreadable text (`undefined`) is a value, though an invalid one, and Apply stays off. A day's control writes `null` for unreadable text as for an empty field, so the filter also reads the date picker's and the date range's parse errors (`ɵparseErrors`, which the range now exposes as `@internal` the way the picker already did).
- New tests: column filter spec "keeps Apply off for text that reads as no number..." (`ge:100`, then 17 digits a long cannot hold: Apply off, Enter emits nothing, emptied it applies as Clear) and "keeps Apply off for text that reads as no day..." (a single day and both ends of a range). With the old `#empty`, both fail.

R1-3: raised, per Ahmad's ruling (D-526) relayed by the coordinator, after the savings search came up short. Local Acme Release builds: 245.25 KB on the round's head (CI 245.27). Folding `/page-names` into the shell's file, by dropping it from recents, measured 245.06 KB: still over 245, and a behaviour change, so not kept. What is left of the round's first-frame bytes is the app bar's and pinned bar's rings, the users' badge tones and the `ɵhas` check, each of them behaviour. The Acme initialJs warn line moves 245 → 245.5, the smallest 0.5 KB step above the CI measure. Its note cites the ruling, the 245.27 and 245.25 figures and the saving tried. Local Acme Release build on fix1: 245.27 KB (14 files), under the new line with no warning; searchRoute 120.72, detailsRoute 92.52, corePrimaryFirstFrame 56.54. No other budget moved.

R1-4: fixed in fix1. `scrollbarSize` returns 0 without caching when the scroller has no box (`offsetWidth === 0`), so the observer measures again once the grid shows.
- New test: grid spec "measures the scrollbar once the grid shows, keeping nothing it read while hidden". The grid first renders under `display: none`, then is shown, and the slack must read the bar's 15 px. With the check removed, it fails (0px).

R1-5: fixed in fix1. `pageKey` returns early while a dialog, alert dialog, menu or listbox is open in a CDK overlay pane. I used roles rather than the suggested `[aria-modal="true"]`: CDK's Dialog defaults `ariaModal` to false, so that selector misses `TmModal`. Tooltips (`role="tooltip"`) do not block the keys.
- New tests: search host spec "leave the keys alone while a dialog is open over the page, its focus dropped to the body" (arrows and Enter are not taken, nothing moves or navigates, then they work again once the dialog closes) and the picker page's "leaves the keys pressed on the page alone..." (neither the picker's results nor the routed page's move under the modal). With the guard disabled, both fail.

R1-6: fixed in fix1, each in the cheapest layer:
- Page keys: search host spec "drive the results from the title, main and the page itself...": arrows, PageUp/PageDown clamped, Shift/Alt and focus on a control leave the key alone, Mod+Enter opens a new tab, Enter navigates. Inert in a picker: the picker page test under R1-5.
- Keyed classes: search host spec "tint the active row only while the keys can move it...": `tm-grid--keyed` from the field and the page, not from a control, and `tm-tiles--keyed` alike. Tiles spec "tints the active tile only while the keys move it...".
- Left/Right: grid list spec "steps a two-dimensional list with Right and Left while the field is empty, mirrored right to left". Tiles spec "steps for a driver in reading order across lines, clamped at the ends" covers `stepActiveRow`.
- `--tm-tiles-inset`: tiles spec "keeps the lattice the inset away from the list's edges...", "windows the lines from the lattice's top, past its inset" and "reveals a tile with the inset kept beyond it".
- `tm-grid--no-range`: header-nav spec "hides the range on a grid that asks for none, where a copy still copies it".
- Reset to default: columns spec "undoes the user's column resizes on Reset to default" (the grid's `resetColumnWidths` is called once).
- Modal footer gap: modal spec "keeps the air of the body's padding between the content and its footer".

R1-7: no code change; the orchestrator's, as the brief directs.

R1-8: fixed in fix1. The `@tellma/core` row now names the `badges` member, the Export menu (grid as shown and selection; one button where the entity takes no import; the template in the Import dialog), "Cancel selection", the `search.<entity>.import` preference and `/page-names` among the shared entry points.

R1-9: fixed in fix1. Both searchRoute notes (`budgets.ts` 118.5 entry and Acme's) now say the pulse was reverted on 2026-12-15 and is no longer in the route.

R1-10: fixed in fix1. The orphaned line is deleted.
