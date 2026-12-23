// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import ts from 'typescript';

import { tmCompressedSize, type TmCompressedSize } from '../common/files.js';
import { TmBuildFailure, type TmBuildProblem } from '../common/problems.js';
import { tmCodeFromSources, tmReadSourceMap } from '../output/source-attribution.js';
import { tmCorePrimaryModules, tmEchartsModule, tmEntryPointChunk, tmEntryPointModule, tmEntryPointRoot, tmHeldModules, tmPackageFileNames, type TmBuildGraph } from '../output/stats.js';

// The application's budgets (spec 0024 §12), measured gzip level 9 on the
// output, with Brotli reported beside. A distribution raises one in its
// package.json, `"tellma": { "budgets": { "<name>": { "error": 280, "note":
// "…" } } }`, and a raise needs its note. The boot script's ceiling grows
// with its string tables: 3 KB for the code with English, which every boot
// script embeds, and 0.4 KB for each further table. Every lazily loaded
// chunk, a `@defer` block's or a route's, gets a line of its own with no
// level, whether or not a budget covers it: its static closure beyond the
// initial set. It has no level because code shared between chunks can move
// from one to another; each platform chunk's own code has its ceiling in its
// package, which the platform's size gate holds.
//
// A route's figure is the static closure of the chunk its host loads with
// import() and of the distribution's layouts on it, beyond the initial set:
// what the first visit to the route loads before it renders. A chunk the
// platform loads on use from there, such as an entity's action dialog, is
// not on the route.
//
// Four interactions have a level on what they add to a page that is already
// open: the static closure of the chunks the interaction loads, less the
// initial set and the page's own. Both are the platform's, stated in
// INTERACTIONS: a distribution's layouts on the page are left out, so a
// layout that loads a part itself can't hide the interaction's growth. A
// failure names the files that grew since the level was set. Every chunk of
// the platform's that an interaction's files load with import() is stated
// there too, as one it loads or as one that waits for a later action; one
// that is neither fails the build, since code moved behind a new import()
// would else leave the figure without a word.
//
// The `@tellma/core` primary on the first frame: the code its modules
// contributed to the initial JavaScript, which it shares with the app and
// Angular, cut out of those files through their hidden source maps and
// compressed alone. It is what this app ships of the primary at once:
// primary code the app does not use is shaken out first, and primary code
// that loads only with import() later is not on the first frame. So it is a
// lower bound of the primary's own weight, the whole entry point, whose
// 58 KB cap, the product owner's, the platform's size gate holds; this line
// has a level of its own, lower than the cap.

/** The name prefix of a lazily loaded chunk's own line, followed by the module it starts at, or the largest it holds when the build gives it none. */
export const TM_LAZY_BUDGET_PREFIX = 'lazy:';

/** The build problem code of a figure over its error level. */
export const TM_BUDGET_EXCEEDED = 'budget-exceeded';
/** The build problem code of a figure over its warn level; a warning. */
export const TM_BUDGET_WARNING = 'budget-warning';
/** The build problem code of a raised budget without a note. */
export const TM_BUDGET_NOTE_MISSING = 'budget-note-missing';
/** The build problem code of a budget the output does not let the build measure. */
export const TM_BUDGET_UNMEASURABLE = 'budget-unmeasurable';

/** The name of the line that weighs the `@tellma/core` primary's code on the first frame. */
export const TM_CORE_PRIMARY_FIRST_FRAME = 'corePrimaryFirstFrame';

/** A budget's levels in KB (1,024 bytes); null where the budget has none. */
export interface TmBudgetLevels {
  /** Over this, the build warns. */
  readonly warn: number | null;
  /** Over this, the build fails. */
  readonly error: number | null;
}

/** One of the application's budgets. */
export interface TmBudgetDefinition extends TmBudgetLevels {
  /** The budget's name, as package.json raises it. */
  readonly name: string;
  /** What it measures. */
  readonly label: string;
  /**
   * What each file of an interaction weighed when its level was set, in KB
   * at gzip level 9, by the name {@link TmBudgetFile} gives it; names under
   * half a KB are left out. A failure compares with them to say which
   * file grew, so a changed level comes with new weights.
   */
  readonly baseline?: Readonly<Record<string, number>>;
}

/** One chunk an interaction loads, by the modules it takes to find it in a build. */
interface TmInteractionChunk {
  /** The chunk's name in a failure, such as `details/tm-child-grid-view`. */
  readonly name: string;
  /** Tests a module's path for the one the chunk starts at. */
  readonly test: (input: string) => boolean;
}

/** An interaction whose download has a level. */
interface TmInteraction {
  /** The budget's name. */
  readonly name: string;
  /** The page it starts from: the chunks already loaded, the page's own first. */
  readonly from: readonly TmInteractionChunk[];
  /** The chunks it loads, its own first. */
  readonly opens: readonly TmInteractionChunk[];
  /** The chunks its files load with `import()` only on a later action, such as a dialog's; the figure leaves them out. */
  readonly later: readonly TmInteractionChunk[];
}

/**
 * A chunk of a Tellma package an interaction reads.
 *
 * @param folder - The package's folder name, such as `tellma-core`.
 * @param entryPoint - The entry point, such as `details`.
 * @param chunk - The module its lazy chunk is named after; the entry point's own chunk when omitted.
 * @returns The chunk.
 */
function chunkOf(folder: string, entryPoint: string, chunk?: string): TmInteractionChunk {
  return chunk === undefined
    ? { name: `${folder}/${entryPoint}`, test: tmEntryPointRoot(folder, entryPoint) }
    : { name: `${folder}/${entryPoint}/${chunk}`, test: tmEntryPointChunk(folder, entryPoint, chunk) };
}

/** The interactions with a level, each from the page that is open when it starts to what it loads. */
const INTERACTIONS: readonly TmInteraction[] = [
  {
    // A record's page, no child grid shown yet, to a child grid being edited: the grid, its editors and its on-demand parts.
    name: 'editableGrid',
    from: [chunkOf('tellma-core', 'details')],
    opens: [
      chunkOf('tellma-core', 'details', 'tm-child-grid-view'),
      chunkOf('tellma-core', 'entity-editing'),
      chunkOf('tellma-core-ui', 'grid-editing'),
      chunkOf('tellma-core-ui', 'grid', 'grid-deferred'),
    ],
    // A calendar opened, a picture edited, a paste of entities, the picker's search dialog, and a grid that failed.
    later: [
      chunkOf('tellma-core-ui', 'date-picker', 'tm-date-popup'),
      chunkOf('tellma-core-ui', 'image', 'tm-image-edit-pane'),
      chunkOf('tellma-core-ui', 'grid', 'grid-recovery'),
      chunkOf('tellma-core', 'entity-editing', 'tm-entity-paste'),
      chunkOf('tellma-core', 'search'),
    ],
  },
  {
    // The reports' own page to the studio with every part it draws unasked: the definition, the preview and the checks.
    // The studio is a record's create page, so the details host loads with it.
    name: 'reportStudio',
    from: [chunkOf('tellma-core', 'reports', 'tm-reports-page-body'), chunkOf('tellma-core', 'reports')],
    opens: [
      chunkOf('tellma-core', 'report-studio'),
      chunkOf('tellma-core', 'report-studio', 'tm-studio-definition'),
      chunkOf('tellma-core', 'report-studio', 'tm-studio-preview'),
      chunkOf('tellma-core', 'report-studio', 'tm-studio-checks'),
      chunkOf('tellma-core', 'details'),
    ],
    // One item of the definition opened.
    later: [chunkOf('tellma-core', 'report-studio', 'tm-studio-item-editor')],
  },
  {
    // A report shown as a table to one shown as a chart: the chart renderer and the engine.
    name: 'firstChart',
    from: [chunkOf('tellma-core', 'reports', 'tm-report-page-body'), chunkOf('tellma-core', 'reports')],
    opens: [chunkOf('tellma-core', 'reports', 'tm-report-chart'), chunkOf('tellma-core-ui', 'chart', 'chart-engine')],
    later: [],
  },
  {
    // A dashboard's page, which the details host holds, to its editor.
    name: 'dashboardEditor',
    from: [chunkOf('tellma-core', 'dashboards', 'tm-dashboard-page'), chunkOf('tellma-core', 'dashboards'), chunkOf('tellma-core', 'details')],
    opens: [chunkOf('tellma-core', 'dashboards', 'tm-dashboard-editor')],
    // The gallery of widgets and the two dialogs.
    later: [
      chunkOf('tellma-core', 'dashboards', 'tm-dashboard-gallery'),
      chunkOf('tellma-core', 'dashboards', 'tm-widget-dialog'),
      chunkOf('tellma-core', 'dashboards', 'tm-dashboard-settings'),
    ],
  },
];

/** The application's budgets, with the platform's levels. */
export const TM_BUDGETS: readonly TmBudgetDefinition[] = Object.freeze<TmBudgetDefinition[]>([
  { name: 'initialJs', label: 'Initial JavaScript, with the modulepreloaded /shell and /attention', warn: 230, error: 260 },
  { name: 'initialCss', label: 'Initial CSS, fonts excluded', warn: null, error: 40 },
  // Raised from 110 KB to 112.5 KB for the search page's return and trees:
  // measured 108.68 before and 112.38 after (+3.70 KB). The return's rule and
  // the tree's model, grid and tiles load in lazy chunks; the route carries
  // the host's side of them: the return's load and its restore beside the
  // first read, the page state's remember before a row opens, the tree's
  // loads and its stored expansion before they land, and the seam the tree's
  // toggle, notice, legend and grid render through. The level is that measure
  // rounded up, within 1.25 times the 110 KB the route was specified at; the
  // overage is a listed deviation.
  // Raised from 112.5 KB to 113.5 KB for @tellma/core/entity's TmEntityActions
  // service, which the details page's record actions use: measured 112.39
  // before and 113.00 after (+0.61 KB) on the fixture's build, and 113.00
  // after on Acme's. The route loads no new modules; it loads the entity
  // entry point's static code in one chunk it shares with the details route,
  // so the service's code (offered, confirmation, run and dialog), the
  // English strings it reads and the editable test it calls, which nothing
  // used before, land in that chunk. The level is that measure rounded up,
  // within 1.25 times the 110 KB the route was specified at.
  // Raised from 113.5 KB to 114 KB for the search page's column editor:
  // measured 113.62 after on the fixture's build. The editor itself loads in
  // a lazy chunk on the first press of a Columns button; the route carries
  // the host's side of it in @tellma/core/search's main chunk (27.83 before
  // and 28.79 after, +0.96 KB): the Columns buttons' wiring, the calculation
  // state's Columns action, the set-columns page action, and the column
  // change's limit and list rules. The level is that measure rounded up,
  // within 1.25 times the 110 KB the route was specified at.
  // Raised from 114 KB to 114.5 KB for paging a details record through
  // search results: on this work's own base Acme's build measured 112.76
  // before (112.75 on CI) and 113.65 after (+0.89 KB). Almost all of it is a
  // chunk split, not new code: the details page's paging chunk imports the
  // pager too, so the build moves the pager out of the search host's chunk
  // into a chunk of its own (16 files to 17), where it compresses alone and
  // is reached through cross-chunk imports; the two chunks measure 31.70
  // together against the host's 30.81 before. The pager's previous and next
  // guards are paid for within its own line, and the form field's slot after
  // its label and the picker pages' depth token add about 0.01 KB. No saving
  // is left: any page that shares the pager with the search page splits it
  // so. With the column editor, Acme's build measured 114.46 (the
  // fixture's 114.47); the level is that measure rounded up to the next
  // 0.5 KB, within 1.25 times the 110 KB the route was specified at.
  // Raised from 114.5 KB to 115 KB for the search page's selection bar:
  // @tellma/core/search's main chunk measured 28.79 before and 28.99 after
  // (+0.20 KB) for the deferred block that loads the bar once the first read
  // has answered, its error branch, the page it is handed with the ready
  // signal, and the leading group's swap. The bar, its page actions and the
  // bulk runs are lazy chunks the route never loads statically, and the
  // entity actions' ids and label keys they share with the details page
  // live in @tellma/core/private, which only those lazy chunks import. On
  // the tree merged with the column editor and paging, Acme's build
  // measured 114.62 and the fixture's 114.62; the level is that measure
  // rounded up to the next 0.5 KB, within 1.25 times the 110 KB the route
  // was specified at.
  // The stock users pages (the user's details layout, its memberships grid
  // and window editor, its Sign-in tab, and the Invite and Issue
  // credentials dialogs) cost the route 0.19 KB: on the tree before the
  // selection bar, local Release builds of Acme measured 114.46 before them
  // and 114.65 after. The route loads none of their code, which is in
  // @tellma/core/admin and its lazy dialogs; its files and the linked
  // measures of the search and details entry points did not change, so the
  // bytes are in the chunks the app build splits from code the route shares
  // with @tellma/core/admin. With the selection bar, Acme's build measured
  // 114.81 and the fixture's 114.82, within the level, which stays at 115.
  // Raised from 115 KB to 116 KB for the search page's picker mode, its
  // drill-through list mode and its hatch: @tellma/core/search's main chunk
  // measured 28.99 before and 29.99 after (+1.00 KB) for the host's picker
  // mode, the list's fixed leaves, include-inactive rule and Open in link,
  // the back crumb with the drill state its replace writes carry, a child
  // list's hold of its first read until the owner's code lands, and row
  // links bound as URL trees. The picker page and the owner resolution are
  // lazy chunks the route never loads statically. Acme's build measured
  // 114.62 before and 115.67 after (+1.05 KB), and 115.86 on the tree
  // merged with the stock users pages; the level is that measure rounded up
  // to the next 0.5 KB, within 1.25 times the 110 KB the route was
  // specified at.
  // Raised from 116 KB to 116.5 KB for the grid's dependentEdits and its
  // delete plan, which the role page's permissions grid needs: every grid on
  // the route carries them, since the engine and the grid entry point are
  // shared with editable grids. The linked measures grew by 0.30 KB:
  // @tellma/core-ui/grid 40.58 to 40.67, @tellma/core-ui/grid-engine 14.76
  // to 14.94 and the @tellma/core-ui primary's strings 9.21 to 9.24. Before
  // the merge with the picker mode the fixture's build passed the 115 level
  // without them and measured 115.20 with them; on the merged tree Acme's
  // build measured 116.22. Savings taken are those the three entry points'
  // notes name: the transaction channel and the dependent edits share one
  // write builder, the delete command and the menu share one deletion plan,
  // and the announcement's kept clause has one plural form. The level is that
  // measure rounded up to the next 0.5 KB, within 1.25 times the 110 KB the
  // route was specified at.
  // Raised from 116.5 KB to 117 KB for the coded reports' route joining the
  // route table, with the stored reports' page and reports page in the core
  // feature's declaration: the fixture's build measured the route at 116.72
  // against 116.50 before (+0.22 KB). The route loads no new module; the
  // shared chunks split further with @tellma/core/reports' lazy chunks now
  // in the build. The level is that measure rounded up to the next 0.5 KB,
  // within 1.25 times the 110 KB the route was specified at.
  // Raised to 118.5 KB by the product owner on 2026-12-14 for the search
  // page's design pass: icons on New, Export and Import, whose Upload and
  // Download glyphs are shared with other routes and so load as chunks of
  // their own that the route counts, the page's own keys (arrows and Enter
  // with focus on the page, Right and Left over the tiles), the pager's width
  // taken from its widest text, the tiles' inset, the selected option's
  // marker on the start side in right-to-left and the loading bar's pulse
  // under reduced motion, which was reverted on 2026-12-15 and is no longer
  // in the route. The fixture's build measured the route at 118.25 (116.72
  // last noted); Acme's went from 117.81 to 119.12 on local Release builds
  // of the same trees. The level is that measure rounded up to the next
  // 0.5 KB.
  // Raised to 119.5 KB by the product owner on 2026-12-14 for the design
  // pass's second round: columns that fill the grid until resized, with a
  // double-click that undoes the resizes, rows carried past the last column,
  // the header's line drawn by a band behind the scroller, the hover, checked
  // and keyed row tints, the search grid without its cell range, the Filters
  // button's corner count and the declared badge cells. The fixture's build
  // measured the route at 119.12 (118.25 before); Acme's went from 119.12 to
  // 120.04. The level is that measure rounded up to the next 0.5 KB.
  // Raised to 120 KB by the product owner on 2026-12-14 for that round's
  // last fixes: the frozen row-end column, rows reaching the inline end with
  // no reserved gutter, one rule per row and under the header, the header
  // action's opt-in dot, the overlay keeping the focus it drops, the Cancel
  // label on the selection bar and the active row's tint on hover. The
  // fixture's build measured the route at 119.55 (119.12 before). The level
  // is that measure rounded up to the next 0.5 KB.
  // Raised to 120.5 KB by the product owner on 2026-12-17 for the search
  // page's chunk-error view (a chunk of the page's own that does not load
  // shows client-outdated or offline in the rows' place, with Try again on
  // the shared rule): the search entry point went from 31.45 to 31.99 KB,
  // and the fixture's build measured the route at 120.11. The level is that
  // measure rounded up to the next 0.5 KB.
  // Raised to 121 KB by the product owner on 2026-12-20 for the third round
  // of human testing: enums shown as text unless a badge's tones are given,
  // an empty picture's image placeholder in the value view, inputs in the
  // app's direction, hints close under their box and links themed by
  // default. The fixture's build measured the route at 120.62 (120.11
  // before). The level is that measure rounded up to the next 0.5 KB.
  { name: 'searchRoute', label: 'The search route beyond the initial set', warn: null, error: 121 },
  // Raised from 80 KB to 80.5 KB for the chunk-split cost of the search page's
  // lazy entry points (filters, tiles, the tabs menu and the segmented
  // control): measured 78.66 before and 80.12 after (+1.46 KB). The details
  // route loads no new modules; the shared chunks it loads now come in more
  // pieces, with their cross-chunk imports and less shared gzip context.
  // Raised from 80.5 KB to 81.5 KB for the details page's save flow (the
  // error summary, the error dialog paths and the save controller's on-use
  // code): measured 80.12 before and 81.09 after (+0.97 KB).
  // Raised from 81.5 KB to 82 KB for the details page's record actions'
  // part on the route: the frame's deferred block that loads them, its
  // placeholder holding the places of the declaration's promoted buttons and
  // the Actions trigger, New's move into the Actions menu below lg, and the
  // controller's busy state the actions set. An estimate of about +0.55 KB
  // over 81.09, since no local build ran and the gate measures on CI; the
  // actions themselves, their enablement and reasons, the menu and their
  // runs are lazy chunks the route never loads statically.
  // Raised from 82 KB to 82.5 KB for the deferred block's error state (New
  // kept on the toolbar below lg and the trigger's offline reason when the
  // actions' code cannot load) and Edit waiting for a write in flight: an
  // estimate of about +0.3 KB, about 81.95 in all, at the old line. Measured
  // after both: 82.14 on Acme's build and 81.40 on the fixture's (80.34
  // before the record actions).
  // Raised from 82.5 KB to 85 KB for drafts, state restoration and the
  // child-row link's part on the route: the details entry point measured
  // 22.98 before and 25.33 after on the linked measure (+2.35 KB), so an
  // estimate of about 84.5 on Acme's build from its 82.14, since the route is
  // measured on CI only; the level is that estimate rounded up with half a
  // KB for the estimate's error. The draft's writer, restore and reconcile,
  // the snapshots with their page state, and the strip's notice are lazy
  // chunks the route never loads statically. The first review's fixes
  // measured 25.48 on the entry point (+0.15 KB), about 84.65 on Acme's
  // build by the same estimate, within the level.
  // Raised from 85 KB to 85.5 KB for the core feature's stock admin pages:
  // measured 85.05 on Acme's CI build, where the route is measured, against
  // the estimated 84.65 before. The route loads none of the admin pages'
  // code; the new @tellma/core/admin entry point shares the details, entity
  // and editor code with it, so the app build splits that shared code into
  // more pieces. The level is that measure rounded up to the next 0.5 KB.
  // Raised from 85.5 KB to 86.5 KB for paging through search results,
  // the entity picker's Create and Edit page and the page and form context:
  // on this work's own base CI run 46871765596 measured 84.36 on Acme's
  // build before them (84.37 on a local Release build), and a local Release
  // build measured 85.86 after them (+1.50 KB); the details entry point
  // measured 25.48 before and 26.56 after on the linked measure (+1.08 KB).
  // With the stock admin pages, a local Release build of Acme measured the
  // route at 86.49; the level is that measure rounded up to the next
  // 0.5 KB. The pager, the picker page and the context are lazy chunks the
  // route never loads statically.
  // Raised from 86.5 KB to 87 KB with the search page's selection bar:
  // Acme's Release build measured 86.55 against 86.49 before (+0.06 KB).
  // The route loads no new module: the details page's record actions are a
  // lazy chunk, and the entity actions' ids and label keys it now shares
  // with the search page's selection bar are @tellma/core/private's, which
  // only lazy chunks import. The growth is the shared chunks splitting
  // further with the new lazy chunks. The level is that measure rounded up to the next 0.5 KB,
  // within 1.25 times the 80 KB the route was specified at.
  // The stock users pages cost the route 0.23 KB: on the tree before the
  // selection bar, local Release builds of Acme measured 86.49 before them
  // and 86.72 after. The route loads none of their code; its files and the
  // details entry point's linked measure did not change, so the bytes are in
  // the chunks the app build splits from code the route shares with
  // @tellma/core/admin, whose users details layout uses the details kit,
  // the child grid and the editors. With the selection bar, Acme's build
  // measured 86.78, within the level, which stays at 87.
  // Raised from 87 KB to 89 KB for the page hatch, the compact header
  // and the page action bar's element, with its placeholder and offline
  // fallback: on the tree merged with the selection bar and the users
  // pages, a local Release build of Acme measured the route at 88.83
  // against 86.78 before (+2.05 KB), as the details entry point measured
  // 26.56 before and 28.60 after on the linked measure (+2.04 KB). The level
  // is that measure rounded up to the next 0.5 KB, within 1.25 times the
  // 80 KB the route was specified at. The bar's buttons and menu are a lazy
  // chunk the route never loads statically.
  // Raised from 89 KB to 89.5 KB for the record that follows its entity's
  // shape (a landed record rebuilt from the same read when a save adds a
  // content language) and the one list URL the crumb and a delete's
  // navigation share: a local Release build of Acme measured the route at
  // 89.17, as the details entry point measured 28.92 against its last noted
  // 28.72 (+0.20 KB). The level is that measure rounded up to the next
  // 0.5 KB, within 1.25 times the route's specified 80 KB.
  // Raised from 89.5 KB to 90 KB by the product owner on 2026-12-20 (Ahmad)
  // for the human-testing fixes to the details page: the picker modal's
  // title and band, the Audit info card held back in create mode, the band
  // that reserves the status strip's height and joins the tab order while
  // it scrolls with nothing focusable, and Edit drawn as its icon alone with
  // no pager on a phone. The fixture's build measured the route at 89.63 on
  // CI, a local Release build of Acme at 93.91 against its own 94. The level
  // is that measure rounded up to the next 0.5 KB, within 1.25 times the
  // route's specified 80 KB.
  { name: 'detailsRoute', label: 'The details route beyond the initial set', warn: null, error: 90 },
  // Raised from 170 KB to 200 KB, approved by the product owner on 2026-12-21:
  // the engine loads with the first chart drawn, so a page without one never
  // downloads it. No build reached the engine until the coded reports' route
  // joined the route table; the first build that did, the fixture's, measured
  // it at 199.83 KB gzip (168.86 KB Brotli), one chunk of ECharts' and
  // ZRender's modules (571 KB of the chunk's 586 KB before compression) and the
  // chart wrapper's option, theme and text code (14 KB). The level is that
  // measure rounded up to the next 0.5 KB.
  { name: 'echartsEngine', label: 'The ECharts engine beyond the initial set', warn: null, error: 200 },
  // The four interactions' levels, new on 2026-12-23. In the order below, a
  // local Release build of Acme measured 164.89, 105.73, 208.89 and 18.76 KB,
  // and the fixture's build 165.14, 105.95, 208.91 and 18.78. Each level is the
  // larger rounded up to the next 0.5 KB; the weights are Acme's, by names an
  // app built on the published packages gives the same code.
  {
    name: 'editableGrid',
    label: 'Opening an editable grid, from the details route',
    warn: null,
    error: 165.5,
    baseline: {
      'tellma-core-ui/grid': 56.13,
      'tellma-core-ui/entity-picker': 13.82,
      'tellma-core/entity-editing': 13.34,
      'tellma-core-ui/select': 9.57,
      'tellma-core-ui/grid-editing': 7.89,
      'tellma-core-ui/menu': 7.52,
      'tellma-core-ui/image': 7.02,
      '@angular/cdk/fesm2022/dialog.mjs': 6.45,
      'tellma-core-ui/chip': 5.03,
      'tellma-core-ui/date-picker': 4.77,
      'tellma-core-ui/multi-select': 3.79,
      '@angular/aria/fesm2022/_menu-chunk.mjs': 3.51,
      'tellma-core-ui/form-field': 3.41,
      'tellma-core/details/tm-child-grid-view': 3.36,
      'tellma-core-ui/files': 3.13,
      'tellma-core-ui/grid/grid-deferred': 3.12,
      '@angular/aria/fesm2022/_tree-chunk.mjs': 2.56,
      'tellma-core-ui/checkbox': 2.39,
      'tellma-core-ui/number': 1.97,
      'tellma-core-ui/private': 1.52,
      'tellma-core-ui/input': 1.31,
      'tellma-core-ui/kbd': 0.71,
      'tellma-core-ui/contracts': 0.54,
    },
  },
  {
    name: 'reportStudio',
    label: 'Opening the report studio, from the reports route',
    warn: null,
    error: 106,
    baseline: {
      'tellma-core/report-studio': 16.16,
      'tellma-core/report-studio/tm-studio-definition': 10.93,
      'tellma-core-ui/tree': 9.9,
      'tellma-core-ui/select': 9.57,
      'tellma-core/report-studio/tm-studio-checks': 8.52,
      'tellma-core-ui/menu': 8.19,
      'tellma-core/expression-editor': 7.89,
      'tellma-core-ui/reorder-list': 4.7,
      'tellma-core-ui/popover': 3.54,
      '@angular/aria/fesm2022/_menu-chunk.mjs': 3.51,
      'tellma-core-ui/segmented': 3.43,
      'tellma-core-ui/form-field': 3.41,
      'tellma-core-ui/switch': 2.71,
      '@angular/aria/fesm2022/_tree-chunk.mjs': 2.56,
      'tellma-core/report-studio/tm-studio-preview': 2.04,
      'tellma-core-ui/number': 1.97,
      'tellma-core-ui/drag-drop': 1.62,
      'tellma-core-ui/search-field': 1.55,
      'tellma-core-ui/input': 1.31,
      'tellma-core-ui/kbd': 0.71,
    },
  },
  {
    name: 'firstChart',
    label: 'Showing the first chart, from a report without one',
    warn: null,
    error: 209,
    baseline: {
      'tellma-core-ui/chart/chart-engine': 199.83,
      'tellma-core/reports/tm-report-chart': 6.38,
      'tellma-core/reports/tm-report-drill': 2.47,
    },
  },
  {
    name: 'dashboardEditor',
    label: 'Entering the dashboard editor, from the dashboard page',
    warn: null,
    error: 19,
    baseline: {
      'tellma-core/dashboards/tm-dashboard-editor': 12.06,
      '@angular/cdk/fesm2022/dialog.mjs': 6.45,
    },
  },
  { name: 'workerShell', label: "The worker's shell group", warn: 1536, error: null },
  // Born at 55 KB, the primary's own cap at the time.
  // Raised from 55 KB to 55.5 KB for the core feature's stock admin pages'
  // declarations: measured 55.07 on Acme's CI build (the fixture's 54.53),
  // as the primary entry point grew by 1.06 KB to 56.71 against its 57 KB
  // ceiling. The level is that measure rounded up to the next 0.5 KB, a
  // deviation against the 55 KB spec 0024 sets for the primary, within the
  // 1.25 x 55 = 68.75 KB the product owner allows.
  // Raised from 55.5 KB to 56 KB for the Assignments page joining the core
  // feature: a local Release build of Acme measured 55.58 against 55.41
  // before (+0.17 KB), as the primary entry point grew from 56.98 to 57.13.
  // The weight is the page's declaration, which a feature's entity member
  // carries in the primary because it has no lazy form; no saving was found
  // in the touched code. The level is that measure rounded up to the next
  // 0.5 KB, within the same 1.25 x 55 KB.
  // Raised from 56 KB to 56.5 KB for the coded reports' route joining the
  // route table and the core feature's declaration of the stored reports'
  // page, reports page and sharing dialogs, with the dialogs' loaders: a
  // local Release build of Acme measured 56.06 against the 55.87 last noted
  // (+0.19 KB), and the fixture's build 55.47 against 55.34 on the same tree
  // with the route table and the declaration at their old state. The weight
  // is the declaration's members, which a feature's entity member carries in
  // the primary because it has no lazy form. The level is that measure
  // rounded up to the next 0.5 KB, within the same 1.25 x 55 KB.
  // Raised from 56.5 KB to 56.6 KB by the product owner on 2026-12-14 for
  // the users' declaration's badges, the state shown as a badge with a tone
  // per value in every grid and tile: a local Release build of Acme measured
  // 56.53 against 56.49 before. The weight is the declaration's member,
  // which the primary carries with the stock entities because it has no lazy
  // form. The level is that measure rounded up to the next 0.1 KB, within
  // the same 1.25 x 55 KB.
  // Raised from 56.6 KB to 56.8 KB by the product owner's rulings of
  // 2026-12-17 for two changes to how a page loads. The recovery reload of a
  // script the browser lost (a workaround for a Chromium bug, spec 0024
  // §4.4) adds the guard, the reload and its telemetry event to the primary:
  // a local Release build of Acme measured 56.66 against 56.18 before
  // (+0.48 KB). The route host's synchronous path, which creates a page whose
  // code, launch documents and language are in memory in its skeleton's
  // render, adds 0.09 KB (56.75 with it, 56.66 without). Savings taken: the
  // first navigation's own reload and its navigation-timing read are gone,
  // folded into the recovery; the route host and seven lazy sites share one
  // failure function in place of their own update checks (the admin,
  // attention-pages, dashboards and support entry points each measured
  // 0.02 to 0.05 KB smaller). Measured 56.76 on the final tree. The level is
  // that measure rounded up to the next 0.05 KB, within the same 1.25 x 55 KB.
  // Raised from 56.8 KB to 56.9 KB by the recovery reload's review: it is
  // scoped to a page a service worker controls (the boot side reads the
  // controlling worker and the browser's online state), it reports whether
  // the reloaded document loaded once that document's page has rendered
  // rather than when its navigation lands, and it counts only a reload that
  // started before the document. A local Release build of Acme measured 56.85
  // against 56.76 before (+0.09 KB). Savings taken: the app's reload no longer
  // reads the browser's online state, as the worker's answer that it found no
  // newer version proves the server in reach; the route host reaches the
  // recovery through its injector rather than a field of its own; the scope
  // check reads the navigator once (56.87 before these). The level is that
  // measure rounded up to the next 0.05 KB, within the same 1.25 x 55 KB.
  // Lowered from 56.9 KB to 56 KB by the product owner's ruling of
  // 2026-12-18, once the stock entity declarations' lazy parts had brought
  // the measure down: a local Release build of Acme measured 55.68. The
  // level is that measure rounded up to the next 0.5 KB.
  { name: TM_CORE_PRIMARY_FIRST_FRAME, label: "The @tellma/core primary's code on the first frame, a lower bound of its own weight", warn: null, error: 56 },
  { name: 'codedReports', label: "The Core chunk's codedReports section", warn: null, error: 16 },
  { name: 'bootScript', label: 'tm-boot.js', warn: null, error: 3 },
]);

/**
 * The boot script's error level for a number of string tables.
 *
 * @param tables - The tables TM_BOOT carries, English included.
 * @returns The level in KB.
 */
export function tmBootScriptBudget(tables: number): number {
  // Raised from 3 KB to 3.15 KB for the boot script's half of the recovery
  // reload (a workaround for a Chromium bug, spec 0024 §4.4): it hears the
  // main bundle's loss and reloads once, online under a service worker. An
  // interim level against the 3 KB spec 0024 §4.2 sets, which holds until
  // the workaround is removed; the base then returns to 3 KB. The script
  // with the platform's English strings measured 3,224 bytes (3.15 KB)
  // against about 3,065 before (+0.16 KB). Savings taken: the listener reads
  // one property of the event's target, the guard parses the mark with no
  // optional chaining (which the boot script's target down-levels) and no
  // separate validity check, a refused reload leaves the page as it is
  // rather than drawing the boot page, and the scope check reads the
  // navigator once. A pass over the rest of the script found no saving
  // without a change of behaviour: its re-expressions tried each gzipped no
  // smaller. The sum is rounded to hundredths, so a level reads as it is
  // written.
  return Math.round((3.15 + 0.4 * Math.max(0, tables - 1)) * 100) / 100;
}

/**
 * Whether a module is the platform's: a package's (under `node_modules`) or,
 * in a workspace, the sources of a Tellma package (`tellma-core/…`,
 * `tellma-core-ui/…`, `tellma-locale-ar/…`), rather than the distribution's own.
 *
 * @param input - The module's path, relative to the project folder with forward slashes.
 * @returns Whether it is the platform's.
 */
function isPlatformModule(input: string): boolean {
  return /(?:^|\/)node_modules\//.test(input) || /(?:^|\/)tellma-(?:core|locale)(?:-[a-z0-9]+)*\//.test(input);
}

/**
 * The modules a distribution's features load as settings tabs' bodies: the
 * targets of the `import()` calls written under a `settingsTabs` member of
 * the distribution's own modules, such as
 * `settingsTabs: [{ category: 'invoicing', component: () => import('./settings/invoicing-tab') }]`.
 * Such a body is part of the settings page, so no route figure counts it.
 *
 * @param graph - The build's graph, whose source modules the search reads.
 * @param projectDir - The project folder the graph's module paths are relative to.
 * @returns The bodies' module paths, relative to the project folder with forward slashes.
 */
export function tmSettingsTabModules(graph: TmBuildGraph, projectDir: string): Set<string> {
  const tabs = new Set<string>();
  for (const module of graph.modules.values()) {
    if (isPlatformModule(module.path) || !/\.[cm]?tsx?$/.test(module.path)) {
      continue;
    }
    // A module the build made up, such as a virtual one, has no file to read.
    const file = join(projectDir, ...module.path.split('/'));
    const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
    // Most modules declare no settings tab: only those naming the member are parsed.
    if (!text.includes('settingsTabs')) {
      continue;
    }
    // --- The import() specifiers under each settingsTabs member, resolved against the module's own imports ---
    const specifiers: string[] = [];
    const visit = (node: ts.Node, inTabs: boolean): void => {
      if (inTabs && ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const [argument] = node.arguments;
        if (argument !== undefined && ts.isStringLiteralLike(argument)) {
          specifiers.push(argument.text);
        }
      }
      const tabsMember = ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'settingsTabs';
      ts.forEachChild(node, (child) => visit(child, inTabs || tabsMember));
    };
    visit(ts.createSourceFile(module.path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS), false);
    for (const specifier of specifiers.filter((written) => /^\.\.?\//.test(written))) {
      const target = posix.normalize(posix.join(posix.dirname(module.path), specifier));
      // The build resolved the specifier: the import whose path is the target with an extension or an index file.
      const resolved = module.imports.find(
        (edge) => edge.relative && (edge.path.replace(/\.[cm]?[jt]sx?$/, '') === target || edge.path.replace(/\/index\.[cm]?[jt]sx?$/, '') === target),
      );
      if (resolved !== undefined) {
        tabs.add(resolved.path);
      }
    }
  }
  return tabs;
}

/** A member of a parsed JSON object, or undefined. */
function member(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[name] : undefined;
}

/**
 * Reads the budgets a distribution sets in package.json over the platform's
 * levels, reporting each raise without a note.
 *
 * @param raw - The `tellma.budgets` member of package.json, or undefined.
 * @param bootTables - The boot script's string tables, which set its default level.
 * @param feature - The distribution's slug.
 * @returns The levels by budget name, and the problems.
 * @throws TmBuildFailure when the member is malformed or names an unknown budget.
 */
export function tmReadBudgetLevels(
  raw: unknown,
  bootTables: number,
  feature: string,
): { readonly levels: ReadonlyMap<string, TmBudgetLevels>; readonly problems: TmBuildProblem[] } {
  const levels = new Map<string, TmBudgetLevels>(
    TM_BUDGETS.map((budget) => [
      budget.name,
      { warn: budget.warn, error: budget.name === 'bootScript' ? tmBootScriptBudget(bootTables) : budget.error },
    ]),
  );
  const problems: TmBuildProblem[] = [];
  if (raw === undefined) {
    return { levels, problems };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new TmBuildFailure('package.json: "tellma.budgets" must be an object of budgets by name.');
  }
  for (const [name, setting] of Object.entries(raw)) {
    const platform = levels.get(name);
    if (platform === undefined) {
      throw new TmBuildFailure(`package.json: "tellma.budgets" names the unknown budget '${name}'; the budgets are ${TM_BUDGETS.map((budget) => budget.name).join(', ')}.`);
    }
    const level = (kind: 'warn' | 'error'): number | null => {
      const value = member(setting, kind);
      if (value === undefined) {
        return platform[kind];
      }
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        throw new TmBuildFailure(`package.json: "tellma.budgets.${name}.${kind}" must be a positive number of KB.`);
      }
      return value;
    };
    const set = { warn: level('warn'), error: level('error') };
    levels.set(name, set);
    // --- A raise needs its reason ---
    const raised = (kind: 'warn' | 'error'): boolean => platform[kind] !== null && set[kind] !== null && set[kind] > platform[kind];
    const note = member(setting, 'note');
    if ((raised('warn') || raised('error')) && (typeof note !== 'string' || note.trim() === '')) {
      problems.push({
        code: TM_BUDGET_NOTE_MISSING,
        severity: 'error',
        key: `budget:${name}`,
        feature,
        message: `The budget '${name}' is raised above the platform's level without a "note" saying why.`,
      });
    }
  }
  return { levels, problems };
}

/** One measured figure. */
export interface TmBudgetFigure extends TmCompressedSize {
  /** The budget's name. */
  readonly name: string;
  /** The files measured; zero means the build has nothing the budget measures. */
  readonly files: number;
  /** Why the output does not let the build measure the figure, when it does not; the figure then counts nothing. */
  readonly unmeasurable?: string;
  /** What an interaction loads, by name, largest first; absent on every other figure. */
  readonly parts?: readonly TmBudgetFile[];
}

/** What an interaction loads under one name: a file, or the files an app built on the packages' sources splits an entry point's code into. */
export interface TmBudgetFile {
  /**
   * The Tellma entry point whose code it is, such as `tellma-core-ui/select`,
   * with the chunk's module when the entry point loads it with `import()`,
   * such as `tellma-core/details/tm-child-grid-view`; another package's
   * module, such as `@angular/cdk/fesm2022/dialog.mjs`. The same whether the
   * app is built on the published packages or on their sources.
   */
  readonly name: string;
  /** Its size at gzip level 9, in bytes; its files' together when it has more than one. */
  readonly gzip: number;
}

/** What the budgets measure, from the finished output. */
export interface TmBudgetInputs {
  /** The deployable output. */
  readonly browserDir: string;
  /** The folder the hidden source maps moved to, each at its file's path with `.map` added. */
  readonly sourceMapsDir: string;
  /** The build's chunk graph. */
  readonly graph: TmBuildGraph;
  /** The initial JavaScript: the scripts, their static imports and the modulepreloads. */
  readonly initialJs: ReadonlySet<string>;
  /** The stylesheets `index.html` links. */
  readonly initialCss: readonly string[];
  /** The worker's shell group. */
  readonly shell: readonly string[];
  /** The Core chunk's codedReports section, or undefined when it has none. */
  readonly codedReports: readonly unknown[] | undefined;
  /** The modules the features load as settings tabs' bodies (see {@link tmSettingsTabModules}); none when omitted. */
  readonly settingsTabs?: ReadonlySet<string>;
}

/**
 * Measures every budget's figure.
 *
 * @param inputs - What the budgets measure.
 * @returns One figure per budget, in TM_BUDGETS's order, then one per lazily
 * loaded chunk, in its file's ordinal order.
 */
export function tmMeasureBudgets(inputs: TmBudgetInputs): TmBudgetFigure[] {
  const sizes = new Map<string, TmCompressedSize>();
  const sizeOf = (file: string): TmCompressedSize => {
    let size = sizes.get(file);
    if (size === undefined) {
      size = tmCompressedSize(readFileSync(join(inputs.browserDir, ...file.split('/'))));
      sizes.set(file, size);
    }
    return size;
  };
  const sum = (name: string, files: Iterable<string>): TmBudgetFigure => {
    let gzip = 0;
    let brotli = 0;
    let count = 0;
    for (const file of files) {
      const size = sizeOf(file);
      gzip += size.gzip;
      brotli += size.brotli;
      count += 1;
    }
    return { name, gzip, brotli, files: count };
  };
  const { graph } = inputs;
  const beyondInitial = (files: Iterable<string>): string[] => [...files].filter((file) => !inputs.initialJs.has(file));
  // The engine's figure: the static closure of the chunks holding its modules.
  const echartsEngine = beyondInitial(graph.staticClosure(graph.outputsHolding(tmEchartsModule)));
  // --- A route's figure: its host's chunk and the distribution's layouts on it ---
  const dynamic = graph.dynamicTargets();
  const route = (entryPoint: 'search' | 'details'): string[] => {
    const root = tmEntryPointRoot('tellma-core', entryPoint);
    const used = tmEntryPointModule('tellma-core', entryPoint);
    // The chunk the host's import() loads starts at the entry point, or holds its built bundle.
    const hosts = dynamic.filter((file) => {
      const output = graph.outputs.get(file);
      return (output?.entryPoint !== undefined && root(output.entryPoint)) || (output?.inputs.some(root) ?? false);
    });
    // A layout is a chunk of the distribution's own that the app loads with
    // import() and that uses the entry point, such as one injecting the
    // details context; the platform's own on-use chunks are not layouts, and
    // neither is a settings tab's body, which is part of the settings page
    // and gets a line of its own. A layout that reuses the admin pages'
    // parts, such as a locale field, stays a layout.
    const layouts = dynamic.filter((file) => {
      const output = graph.outputs.get(file);
      const start = output?.entryPoint ?? output?.inputs[0] ?? '';
      if (output === undefined || hosts.includes(file) || isPlatformModule(start) || (inputs.settingsTabs?.has(start) ?? false)) {
        return false;
      }
      return [...graph.staticClosure([file])].some((reached) => graph.outputs.get(reached)?.inputs.some(used) ?? false);
    });
    return beyondInitial(graph.staticClosure([...hosts, ...layouts]));
  };
  // --- An interaction's figure: what it loads beyond the initial set and the page it starts from ---
  const nameOf = tmPackageFileNames(graph);
  const interaction = ({ name, from, opens, later }: TmInteraction): TmBudgetFigure => {
    // The files holding each chunk's starting module, one it starts at before one that only holds it.
    const filesOf = ({ test }: TmInteractionChunk): string[] => {
      const starting = [...graph.outputs.values()].filter((output) => output.entryPoint !== undefined && test(output.entryPoint));
      return starting.length > 0 ? starting.map((output) => output.path) : graph.outputsHolding(test);
    };
    const missing = [...from, ...opens].filter((chunk) => filesOf(chunk).length === 0);
    if (missing.length > 0) {
      // A build with neither the page nor the interaction's own chunk has no such interaction. With only
      // some of them, a chunk was renamed or no longer loads on its own, and the figure would read low.
      return missing.includes(from[0]!) && missing.includes(opens[0]!)
        ? { name, gzip: 0, brotli: 0, files: 0 }
        : { name, gzip: 0, brotli: 0, files: 0, unmeasurable: `The build has no chunk of its own for ${missing.map((chunk) => chunk.name).join(', ')}.` };
    }
    const loaded = graph.staticClosure(from.flatMap(filesOf));
    const files = beyondInitial(graph.staticClosure(opens.flatMap(filesOf))).filter((file) => !loaded.has(file));
    // --- Every platform chunk those files import() is accounted for: loaded already, or one of a later action ---
    const known = new Set([...inputs.initialJs, ...loaded, ...files, ...later.flatMap(filesOf)]);
    const reached = files.flatMap((file) => (graph.outputs.get(file)?.imports ?? []).filter((edge) => edge.kind === 'dynamic' && graph.outputs.has(edge.path)).map((edge) => edge.path));
    const unlisted = [...new Set(reached.filter((file) => !known.has(file)).map(nameOf))].filter((chunk) => /^tellma-/.test(chunk)).sort();
    if (unlisted.length > 0) {
      return {
        name,
        gzip: 0,
        brotli: 0,
        files: 0,
        unmeasurable:
          `The interaction's files load ${unlisted.join(', ')} with import(), and the budget doesn't say when. In INTERACTIONS of @tellma/core-tools (src/checks/budgets.ts), ` +
          `add each to the interaction's "opens" when it loads without another action of the user's, or to its "later" when it waits for one.`,
      };
    }
    // --- What it loads, by name: a workspace build may split an entry point's code over several files ---
    const weights = new Map<string, number>();
    for (const file of files) {
      weights.set(nameOf(file), (weights.get(nameOf(file)) ?? 0) + sizeOf(file).gzip);
    }
    const parts = [...weights].map(([part, gzip]) => ({ name: part, gzip })).sort((a, b) => b.gzip - a.gzip);
    return { ...sum(name, files), parts };
  };
  const reports = inputs.codedReports === undefined ? [] : [inputs.codedReports];
  const searchRoute = route('search');
  const detailsRoute = route('details');

  const figures = [
    sum('initialJs', inputs.initialJs),
    sum('initialCss', inputs.initialCss),
    sum('searchRoute', searchRoute),
    sum('detailsRoute', detailsRoute),
    sum('echartsEngine', echartsEngine),
    ...INTERACTIONS.map(interaction),
    sum('workerShell', inputs.shell),
    measurePrimary(inputs),
    { name: 'codedReports', ...tmCompressedSize(JSON.stringify(inputs.codedReports ?? [])), files: reports.length },
    sum('bootScript', ['tm-boot.js']),
  ];

  // --- Each lazily loaded chunk: its static closure beyond the initial set ---
  for (const root of dynamic.filter((file) => !inputs.initialJs.has(file))) {
    figures.push(sum(`${TM_LAZY_BUDGET_PREFIX}${graph.outputs.get(root)?.entryPoint ?? fileName(graph, root)}`, beyondInitial(graph.staticClosure([root]))));
  }
  return figures;
}

/**
 * Names a file of the build by a module, which outlives the content hash in
 * the file's own name: the module it starts at, else the largest it holds.
 * A published package's lazy chunk is a module whose name has the package
 * build's hash.
 *
 * @param graph - The build's graph.
 * @param file - The file's path.
 * @returns The module's path from its package's folder, or the file's path when it holds no module.
 */
function fileName(graph: TmBuildGraph, file: string): string {
  const output = graph.outputs.get(file);
  const module = output?.entryPoint ?? tmHeldModules(output)[0];
  // From the last package folder on: node_modules', or a Tellma package's sources in a workspace.
  return module === undefined ? file : module.replace(/^(?:.*\/)?node_modules\//, '').replace(/^(?:.*\/)?(?=tellma-(?:core|locale|module)[a-z-]*\/)/, '');
}

/** The least a name must have grown for a failure to list it, in KB. */
const GROWTH = 0.05;

/**
 * Says which of an interaction's files grew since its level was set.
 *
 * @param figure - The figure, over its level.
 * @returns A sentence naming each file that grew, or that the interaction
 * did not load then, by growth; the largest files when none did. Empty for a
 * figure that is no interaction's.
 */
function growthOf(figure: TmBudgetFigure): string {
  if (figure.parts === undefined) {
    return '';
  }
  const baseline = TM_BUDGETS.find((budget) => budget.name === figure.name)?.baseline ?? {};
  const files = figure.parts.map(({ name, gzip }) => ({ name, kb: gzip / 1024, was: baseline[name] }));
  const grown = files
    .map((file) => ({ ...file, by: file.kb - (file.was ?? 0) }))
    .filter((file) => file.by >= (file.was === undefined ? UNLISTED : GROWTH))
    .sort((a, b) => b.by - a.by);
  if (grown.length === 0) {
    return ` No file grew by ${GROWTH} KB since the platform's level was set; the largest: ${files.slice(0, 3).map((file) => `${file.name} ${file.kb.toFixed(2)} KB`).join(', ')}.`;
  }
  const listed = grown.map((file) => `${file.name} ${file.kb.toFixed(2)} KB (${file.was === undefined ? 'new' : `+${file.by.toFixed(2)}`})`);
  return ` Grown since the platform's level was set: ${listed.join(', ')}.`;
}

/** The weight from which a name belongs in a budget's baseline, in KB. */
const UNLISTED = 0.5;

// How far a file's code attributed to the primary through its source map
// may stray from the bytes the stats give the primary's modules in it. With
// the chunks' trailing export statements left out, Acme's six files holding
// primary code read exact but one: the 65 KB shared chunk reads +294 bytes
// (+0.45%), constants the Angular compiler hoists out of a component with no
// mapping of their own, which the run before them takes. Single modules
// stray by up to 40 bytes either way where a run ends a little early or
// late, but within a file those shifts cancel, so no file reads under. The
// band is twice the drift seen over, half that under, and a few bytes for
// the files the primary has little code in. Past it the maps and the stats
// disagree on what the file holds, and the figure would be wrong.
/** The share of the stats' count the attribution may fall under it. */
const ATTRIBUTION_UNDER = 0.005;
/** The share of the stats' count the attribution may run over it. */
const ATTRIBUTION_OVER = 0.01;
/** The bytes the attribution may stray beyond those shares, for files the primary has little code in. */
const ATTRIBUTION_SLACK = 16;

/**
 * Weighs the `@tellma/core` primary's code on the first frame: in each
 * initial file holding any of its modules, the runs the file's source map
 * gives them, joined across files and compressed alone. Every app imports the
 * primary, so a build in which no module is the primary's, or no initial
 * file holds its code, is not measurable, and neither is a file whose map
 * disagrees with the stats.
 *
 * @param inputs - What the budgets measure.
 * @returns The figure, with why it is not measurable when it is not.
 * @throws TmBuildFailure when a file holding primary code has no readable source map.
 */
function measurePrimary(inputs: TmBudgetInputs): TmBudgetFigure {
  const unmeasurable = (reason: string): TmBudgetFigure => ({ name: TM_CORE_PRIMARY_FIRST_FRAME, gzip: 0, brotli: 0, files: 0, unmeasurable: reason });
  const primary = tmCorePrimaryModules(inputs.graph);
  if (primary.size === 0) {
    return unmeasurable("No module of the build is the @tellma/core primary's: neither its built bundle (fesm2022/tellma-core.mjs) nor its public API (tellma-core/public-api.ts).");
  }
  // --- Each initial file's primary code, checked against the stats' count ---
  const pieces: string[] = [];
  for (const file of inputs.graph.outputsHolding((input) => primary.has(input)).filter((path) => inputs.initialJs.has(path))) {
    const bytes = inputs.graph.outputs.get(file)?.bytes ?? {};
    const counted = Object.entries(bytes).reduce((total, [input, held]) => total + (primary.has(input) ? held : 0), 0);
    // A file can hold primary modules with no code there, such as a list of re-exports.
    if (counted === 0) {
      continue;
    }
    const map = tmReadSourceMap(join(inputs.sourceMapsDir, ...`${file}.map`.split('/')));
    const code = tmCodeFromSources(readFileSync(join(inputs.browserDir, ...file.split('/')), 'utf8'), map, (source) => primary.has(source));
    const attributed = Buffer.byteLength(code);
    if (attributed < counted * (1 - ATTRIBUTION_UNDER) - ATTRIBUTION_SLACK || attributed > counted * (1 + ATTRIBUTION_OVER) + ATTRIBUTION_SLACK) {
      return unmeasurable(
        `The source map of ${file} attributes ${attributed} bytes to the @tellma/core primary, where the build's stats count ${counted}; the two disagree on what the file holds.`,
      );
    }
    pieces.push(code);
  }
  if (pieces.length === 0) {
    return unmeasurable('No initial file holds code of the @tellma/core primary, which every app loads at startup.');
  }
  return { name: TM_CORE_PRIMARY_FIRST_FRAME, ...tmCompressedSize(pieces.join('')), files: pieces.length };
}

/**
 * Compares the figures with their levels.
 *
 * @param figures - The measured figures.
 * @param levels - The levels by budget name.
 * @param feature - The distribution's slug.
 * @returns A `budget-unmeasurable` error per figure the output does not let
 * the build measure, and a `budget-exceeded` error or a `budget-warning` per
 * figure over a level.
 */
export function tmBudgetProblems(
  figures: readonly TmBudgetFigure[],
  levels: ReadonlyMap<string, TmBudgetLevels>,
  feature: string,
): TmBuildProblem[] {
  const problems: TmBuildProblem[] = [];
  for (const figure of figures) {
    const level = levels.get(figure.name);
    const kb = figure.gzip / 1024;
    if (figure.unmeasurable !== undefined) {
      problems.push({ code: TM_BUDGET_UNMEASURABLE, severity: 'error', key: `budget:${figure.name}`, feature, message: figure.unmeasurable });
    } else if (level?.error != null && kb > level.error) {
      problems.push({
        code: TM_BUDGET_EXCEEDED,
        severity: 'error',
        key: `budget:${figure.name}`,
        feature,
        message: `${kb.toFixed(2)} KB gzip is over the budget's error level of ${level.error} KB.${growthOf(figure)}`,
      });
    } else if (level?.warn != null && kb > level.warn) {
      problems.push({
        code: TM_BUDGET_WARNING,
        severity: 'warning',
        key: `budget:${figure.name}`,
        feature,
        message: `${kb.toFixed(2)} KB gzip is over the budget's warn level of ${level.warn} KB.${growthOf(figure)}`,
      });
    }
  }
  return problems;
}

/**
 * Formats the figures as a table: gzip and Brotli beside each budget's levels.
 *
 * @param figures - The measured figures.
 * @param levels - The levels by budget name.
 * @returns The table's lines, each ending with a line break.
 */
export function tmFormatBudgetReport(figures: readonly TmBudgetFigure[], levels: ReadonlyMap<string, TmBudgetLevels>): string {
  const rows = [['Budget', 'Gzip KB', 'Brotli KB', 'Warn', 'Error', 'Files']];
  for (const figure of figures) {
    const level = levels.get(figure.name);
    rows.push([
      figure.name,
      figure.files === 0 ? '-' : (figure.gzip / 1024).toFixed(2),
      figure.files === 0 ? '-' : (figure.brotli / 1024).toFixed(2),
      level?.warn == null ? '-' : String(level.warn),
      level?.error == null ? '-' : String(level.error),
      String(figure.files),
    ]);
  }
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => `${row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!))).join('  ')}\n`).join('');
}
