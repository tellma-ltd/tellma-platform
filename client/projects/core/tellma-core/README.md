# @tellma/core

The Tellma app framework: the runtime a distribution's single-page app imports. It splits into
entry points along its lazy-loading lines, so the warm-launch bundle carries only what every page
needs, and each lazy boundary (a page family, the hub, the support tools) is an entry point of its
own.

| Entry point | Holds | Loaded |
|---|---|---|
| `@tellma/core` | The distribution API: `bootstrapTellma`, `provideTellma`, `tmFeature`, the declaration functions (`tmEntity`, `tmPage`, `tmCodedReport`, `tmWidget`, `tmOverride`) and `TM_APP_DECLARATIONS`, the merged declarations; the client metadata's types, its loaders (`tmMetadataLoaders`) and the loaded Core chunk (`TM_CLIENT_METADATA`); the HTTP layer (`TmApi`, `TmApiError`, `TmProblem`), its plain-JSON value types (`TmJson`, `TmDecimal`, `TmId`) and the exact decimal helpers `TmDecimals`; telemetry (`TmTelemetry`) and the app's error handler (`TmErrorHandler`, with its records' type `TmErrorRecord`), the request log with Copy diagnostics (`TmRequestLog`), the running build's identity (`TmAppVersion`) and the support facade (`TmSupport`: Report a problem, the diagnostic file and the dump's sections); the page context and page actions (`TmPageContexts`, `TmPageActions`, `provideTmPageScope`) and the help seam (`TM_HELP_ARTICLES`); the session (`TmSession`, `tmSessionGuard`, `tmParseProfileCookie`), the launch mark (`TmLaunch`) and the single-membership rule (`tmSingleLiveTenant`); the client store (`TmClientStore`, `TmStoreRefusedError`, `TM_DOC_FORMATS`) and the tab bus (`TmTabBus`) with its message catalogue; the leader tab (`TmLeader`: whether this tab leads, the hub's status and the tenant's hub events) and the documents only the leader refreshes (`TM_LEADER_DOCUMENTS`); the boot script's result types and the app clock (`TM_NOW`); the derived router's pieces: the root component (`TmApp`), the route data (`TmRouteData`), the title strategy (`TmTitleStrategy`), the URL builders and classifier (`TmUrls`) with the search query's types; the entity registry (`TmEntities`, with its descriptors once the entity model loads, and the declaration types `tmEntity` takes, typed paths `TmPath` included), display names (`TmDisplayNames`, `tm-display-name`), client permissions (`TmPermissions`) and `tmRowsToObjects`; localization: `TmLocalization` (the language, the regional formats, the calendar and the zones, and their switches with the coalesced locale write), `TmServerText` (server codes and keys through the string packs) and `tmEnglish()`, the platform's English; the device time zone (`TmDeviceZone`: the per-device option that makes a change of the device's zone automatic, and the check that offers, once per change, to follow it; its zone document's types `TmZoneDoc` and `TmZoneUser`), whose check, prompt and document writes are lazily loaded chunks; the app-level keyboard shortcuts (`TmShortcuts`, `TmShortcut`, `TM_RESERVED_SHORTCUTS`, `TM_BROWSER_KEYS`, `TmShortcutConflictError`) and the shell frame's seams (`TmShell` with immersive mode, `TmShellMain`, `TM_SHELL_LAYOUT`); the banners (`TmBanners`) with the input-idle clock (`TmInputIdle`), the attention documents (`TM_ATTENTION_DOCUMENTS`, `TmInboxSummary`, `TmAssignmentsSummary`) and the toast durations (`TM_TOAST_FEEDBACK_MS`, `TM_TOAST_ARRIVAL_MS`); the navigation registry (`TmNavigation`: the launcher's sections and entries, and a stored URL's state), the pins model (`tmPinsKey`, `tmPinnedBarVisibleKey` and the pin types) and the launcher's provider seam (`TM_LAUNCHER_PROVIDERS`); the core feature's stock declarations (`tmUsers`, `tmRoles`, `tmSchedules`, `tmOutgoingEmails`, `tmExports`, `tmImports`, `tmReports`, `tmAccessPage`), the report types (a definition document's `TmReportDocument`, a run's `TmReportResult`, and `TmReportRef` with `tmInlineReport`), the sharing dialogs' loaders (`tmShareDialog`, `tmTransferDialog`), the metadata types of the settings, securables and job handlers, and `tmJsonTextSchema`, whose check loads in a chunk of its own | eager |
| `@tellma/core/attention` | The attention surfaces every page shows: the banner host (`tm-banner-host`), which renders the banner row from `TmBanners` and announces each banner as it is queued; the attention model (`TmAttention`: the bell's and the tray's badges, the open panel, the verbs with their same-frame overlays); the arrival engine (`TmArrivals`, with the `tmNotificationToastsKey` preference); the outcome toasts (`TmOutcomeToasts`, whose toasts load as a chunk with the first outcome); and the bell's and the tray's app-bar buttons (`TmAttentionButton`, under `tm-bell-button` and `tm-tray-button`), whose panels load as a chunk of their own on first intent | eager, preloaded with the app |
| `@tellma/core/attention-rows` | The attention rows the panels, the arrival toasts and the home page share: the server text of notifications, jobs and assignment captions (`TmAttentionText`), the assignment list (`tm-assignment-list`, in its tray and home variants, either party), `tmIcuArguments`, the lookup of the record that owns a job, the rule a page follows a job by (the job details page's and the import page's), and the row anatomy and keyboard model the attention lists share | with the code that imports it |
| `@tellma/core/attention-pages` | The attention pages' bodies: the Notifications section of My settings (`tm-notification-settings`, `TmNotificationSettings`), which edits the signed-in user's or, given a user id, another user's arrival pop-ups and each notification type's channels and saves every change itself, and its page (`tm-notification-settings-page`, `TmNotificationSettingsPage`), which the hub renders as the section's body and which publishes its page context; and, for the core feature's declarations alone, the Notifications, Assignments and Jobs pages' list cells, the job details layout and the notification open route's page | lazy, with the pages that show it |
| `@tellma/core/admin` | The stock admin pages' parts, which the core feature's declarations load: so far the five locale fields (`tm-language-field`, `tm-calendar-field`, `tm-time-zone-field`, `tm-region-field` and `tm-digits-field`), each in a details layout or standalone, the user page (`tm-user-details` and the parts a distribution's layout reuses) with its Invite, Issue credentials and Preferences dialogs, each dialog in a chunk of its own, the Access tab (`tm-user-access`) and the access page (`TmAccessPage`), whose bodies load in chunks of their own, the role page (`tm-role-details` and the parts a distribution's layout reuses), whose permissions grid and members list load in chunks of their own, the settings page (`TmSettingsPage`, its source, `injectTmSettings`, `tm-setting-field` and the generic body `tm-settings-category`), and the My settings hub (`TmMeHub`: Profile through `tmMeSource` and `TmMeProfileLayout`, Language & region with `tm-auto-time-zone` and Display, each in a chunk of its own, and the Notifications section, which it loads from `@tellma/core/attention-pages` with `import()`), the JSON text field (`TmJsonField`), the Exports and Imports pages' Resource cell (`TmEntityNameCell`) and layouts, each layout in a chunk of its own, and the Schedules and Outgoing emails pages' layouts and the schedules' Job cell, each in a chunk of its own, the email's with its sandboxed body viewer | lazy, with the pages that show them |
| `@tellma/core/shell` | The shell frame both shells render (the skip link, the `header` with the app bar, banner row and pinned bar, the one scrolling `main`, and the reserved `aside`); the tenant shell with its app bar (the wordmark, Menu and search, the installed-mode Back and Forward, a lazy chunk loaded only once the app runs installed, the distribution's slots, the reserved bell and tray boxes, the markers and the session button), its pinned bar and its states, and `TmPins`, the user's pins in the routed tenant; the session menu, the markers' popovers and the slots' panels, a lazy chunk the app bar loads at idle; the pinned bar's menus, popover and drag and drop, a lazy chunk the bar loads at idle; the About, Shortcuts and Manage pins dialogs, a lazy chunk each; the tenantless shell with the tenant picker at `/tenants` and the signed-out page, a lazy chunk of this entry point that their routes load | eager, through `import()`; the overlays, the dialogs, the installed-mode history and the tenantless pages lazy |
| `@tellma/core/memory` | The tab's memory of its pages: page state (`TmPageState`, `tmPageStateKey`) and tree expansion (`TmTreeExpansion`), which the page hosts load with them | lazy |
| `@tellma/core/drafts` | A tab's unsaved form copies (`TmDrafts`), which the hosts that edit records (the details page, the stock pages, the report studio) load with them | lazy |
| `@tellma/core/page-snapshot` | `tmSerializePageContext` and `TmPageContextSnapshot`: a page context read once into plain JSON, for the support dump and a future assistant | lazy, through `import()` by its callers |
| `@tellma/core/recents` | The recently visited pages (`TmRecents`), which the launcher and the home page list; the app loads it with `import()` after its first render, when visits start to count | lazy, through `import()` after first render |
| `@tellma/core/entity` | The view side the search and details pages share over the entity model: select plans (`tmSelectPlan`), which turn column keys into one query's terms and type its rows; value formats (`TmFormats`); the typed value in view mode (`tm-value`); a plan column's read-only grid column (`tmGridColumnFor`); the context of the pages an entity picker opens (`TmEntityPickerContext`); the client check of a picked file against its blob kind (`tmCheckBlobFile`); the entity actions (`TmEntityActions`) with their dialogs (`injectTmActionDialog`) and the confirmation loop (`TmConfirmations`), whose dialogs load on first use; the server error paths a form's errors land by (`tmSplitErrorPath`, `tmWalkErrorPath`); client Queryex: the lexer (`tmQxLex`), the tree builder (`tmQx`) and the canonical printer (`tmQxPrint`); and column filters: the `f.` value (`tmParseFilter`, `tmFormatFilter`), its leaf (`tmFilterLeaf`) and its chip sentence (`tmDescribeFilter`, `tm-filter-description`) | lazy, with the page families |
| `@tellma/core/entity-editing` | The edit side over the entity model, which a page or dialog loads when it edits and a read-only page never reaches statically: the typed value in edit mode (`tm-value-editor`); the edit mode of the details layout kit's fields, which `tm-field` loads with `import()` on the first edit or once the record may be edited; the entity picker binding (`TmEntityPickers`), the entity fields over it (`tm-entity-field`, `tm-entity-multi-field`) and the page their pickers open (`TmLazyPickerPage`, which loads Advanced search's page from `@tellma/core/search` and Create… and Edit…'s page from `@tellma/core/details` with `import()`); and the column of a form's child grid that edits its cells (`tmEditableGridColumnFor`), whose paste resolver loads on the first paste. `@tellma/core/entity`'s generated action dialog loads it with `import()` | lazy, with the editing pages and dialogs |
| `@tellma/core/uploads` | A form's uploads (`TmUploads`), which a form's host provides (a details record does in every mode) and the value editor lists its uploads in: the paths with an upload in flight, each one's progress, the blob each staged and the paths whose upload failed, with `removeRow` to move a collection's uploads up past a removed row and `cancelAll` to discard them all, as Cancel does; what a failed upload says (`tmUploadFailure`); an entry point of its own so that the search page, which imports `@tellma/core/entity`, never carries it | lazy, with the details page or the edit side |
| `@tellma/core/details` | An entity record's details page: the routed host (`TmDetailsHost`) behind every `/{t}/{segment}/{id}` and `new` route, which reads, views, edits and creates the record, keeps an edit's draft in the tab and resumes it after a reload, returns to a record the tab remembers with no request, and shows the child row a `child` link names; the source page (`tm-details-page`, `TmDetailsPage`) over any other `TmDetailsSource`; the entity source (`tmEntitySource`); the record's context a layout reads with `injectTmDetails()`; the layout kit a layout is written in (`TmDetailsKit`: `tm-details-card` and its sections, `tm-field` with its own edit and view templates, `TmFieldGroup`, `tm-child-grid` and `tm-child-files` for child collections, `tm-details-tabs`, `tm-details-aside`, `tm-details-audit`, `*tmDetailsExtra`, `tmDetailsTitleExtra` and `tmDetailsHeaderBand`); the page action bar (`tm-page-action-bar`, `TmPageActionBar`), the compact header's end, which a page outside the host may render in its own `tm-page-header`; the validation every record's form gets (`tmDetailsPlatformSchema`); and the editor's leave guard (`tmLeaveGuard`) and dialogs (`TmDetailsDialogs`), which any editor page may reuse; and, in chunks of their own, the pager through search results, the entity picker's Create… and Edit… page, the page context, and the follow of a source's `changes` | lazy, with the first details route |
| `@tellma/core/dashboards` | The dashboard grid (`tm-dashboard-grid`, `TmDashboardGrid`) with its tiles (`TmDashboardTile`) and its layout (`tmPackDashboard`); the tenant home: the host the home route renders (`TmHomeHost`), which renders a feature's `home` hatch in place of the platform's home page (`TmHomePage`), its greeting and date line (`TmHomeGreeting`) and its widgets (`TM_HOME_WIDGETS`); the bodies of the core widget types, which their declarations load; a stored dashboard's model (`tmDashboardModel`), the binding of a report tile's arguments (`tmBindWidgetArguments`), and the loader of the stored dashboard's page (`tmDashboardPage`), the details page's hatch for `core.Dashboard` | lazy, with the home route |
| `@tellma/core/column-filter` | `tm-column-filter`, the control that edits one column's filter: the operator, the values each column kind takes (a text input, exact number inputs, a date or a date range, an enum's checkboxes, multi-select or searchable multi-picker, true or false, related rows), Clear and Apply | lazy, when a column header's filter popover first opens |
| `@tellma/core/expression-editor` | `tm-expression-editor`, the editor of one Queryex clause: a fixed-height box with the code drawn in colour under a native textarea, a status line with the problems list (F8 and Shift+F8 step through them), the clause's parameter chips, an insertion at the caret as one undo step (`insertAtCaret`) and a dropped path re-spaced, a form field control and a grid's popup cell editor; the draft its editors of one query share (`injectTmQueryexDraft`), which checks every clause with `queryex/discover` once the typing pauses; and the Queryex text it reads and writes beside the lexer: a text's parameters (`tmQxParameters`) and an insertion that never splits a token (`tmQxInsert`) | lazy, with the search page's advanced filter, the role editor's permission filters, the report studio and report parameters |
| `@tellma/core/path-picker` | `tm-path-picker`, a root entity's fields as a tree: column keys or Queryex paths, navigations as branches, a multilingual group as the field in the reader's language with each slot below it, image and file navigations, date parts in the active calendar, a search three navigation steps deep, `tm.path` drags whose text is valid Queryex, activation and selection; paths the user cannot reach never show | lazy, with the search page's column chooser and advanced filter, the role editor and the report studio |
| `@tellma/core/search` | An entity's search page and the drill-through list, one host (`tm-search-host`, the entity routes' component): the page header with the search field, Create, the declared page actions, Refresh and the pager; the grid over one read per query, with its links, skeleton rows, the results region's states and its row menu (Open in new tab, Copy link); the tiles in the grid's place, loaded the first time they show, and the view toggle; the tabs, as a segmented control, a menu button or a Filters popup group by width; each column's filter button and the Filters popup (the filter expression, Active only, the declared custom filters, the applied filters as chips), loaded on the first click of a filter button; type-to-search, the field's pending Enter and the undo anchor; the page state a return restores from with no request (the snapshot the page remembers as it is left and before it opens a row, and the rule that restores it when its rows still answer the query), loaded beside the first read; a tree entity's rows as a browse tree or, under a search, a search tree with its context rows and legend, with the Tree or List toggle, the remembered expansion and a too-large tree's list, whose model (with the toggle, the notice and the legend) and tree grid load beside a tree entity's first read and whose tree of tiles loads the first time it shows; the selection bar in the leading group's place while rows are selected (the count, the Actions menu with Activate, Deactivate, the entity's actions, the declared page actions over the selection and the deletes, and Clear selection), loaded once the first read has answered, and the bulk actions' runs through the confirmation loop, loaded with the first one; the host's page context and page actions; the offline or client-outdated view in the rows' place when a chunk of the page's own does not load, whose Try again loads the document again; the drill-through list's fixed filter from its link, its crumb back to the page the drill came from (or to the reports for a bare link), and, in a chunk loaded right after the first render, its chips (the drill's own, or the server's parse of a bare link's filter) and its way to the entity's own search page, and a child entity's rows opening their owner on the row, whose way up loads in a chunk of its own before such a list reads; Export (a menu of the grid as shown, the selection and the import template, or one button where the entity takes no import) and Import in the page header, or under More below `sm`, loaded right after the first render, with the export's run (a direct download, or a background export past the direct cap that the bell tracks) in a chunk loaded with the first export, and the import dialog (the file, its check with the columns, the mode, the row key and All or nothing, and the result; one that may have gone through closes it, and the error says to check the list first) in a chunk loaded with the first Import, whose check step is a chunk of its own; and, in a chunk of its own that the entity picker loads, the picker's Advanced search page (the host in picker mode in the picker's modal, which closes with the pick, or with a multi-picker's whole selection on Done). A declaration's results component and display cells reach the page through `injectTmSearch` and the `TmSearchCell` base. Its query model (where a page's query state comes from, its canonical URL, how a change reaches history and the preferences, the rows request and its diagnostics) is internal, and so are the page's view parts (the field in the form field's chrome with its keys, the results region's states); the types a declaration and the details page name (`TmTileDeclaration`, `TmCustomFilterDeclaration`, `TmSearchPageActionDeclaration`, `TmSearchContext`, `TmColumnPreference`, `TmSearchSnapshot`) are the primary's, types only | lazy, with the route |
| `@tellma/core/import-result` | `tm-import-result-view` (`TmImportResultView`), what an import came to: a completed import's counts, its child rows' counts and its warnings, or a refused or failed import's errors (the first 100, the count of the rest, and Copy errors), and the rows a stopped import saved; it reads an import's outcome, a refused import's problem body and a background import's stored result, and registers `tm.importResult` with its first view | with the code that imports it |
| `@tellma/core/reports` | The report host (`tm-report-host`, `TmReportHost`), which runs one report in a page, a card, a widget or the assistant: its run (one per change, a superseded run aborted), the reloading bar, the states (fill in, no data, too much, needs fixing, a calculation error, stopped), the footer and Export; the parameter bar, whose fields commit one at a time and which below `sm` is a Parameters button with a summary over a drawer; `tm-report-parameter-field` (`TmReportParameterField`), one parameter's field; `tmReportArgsFromUrl` and `tmReportArgsToUrl`, a page's arguments as `p.*` query parameters; the list and summary renderers over the grid, and the pivot and chart renderers, each in a chunk of its own that loads with the first result of its kind; drill-through from a summary row, a pivot cell or a chart point to the drill-through list, and Export to Excel, each loaded with its first use; `tm-report-cell` (`TmReportCell`), one value as the built-in tables render it; `injectTmReportHost()`, which a coded report's own component reads; and the report pages the reports declaration loads: `TmReportPage`, a stored report's page inside the details host (its About popover, its parameter band and its actions: Share, Refresh, Export, Show as table, Edit, Expand all, Collapse all and Copy link), `TmCodedReportPage`, a coded report's page at `/:t/reports/:key` under its own header (and the forbidden view for a user without its permission), and `TmReportsPage`, the reports page's results region (the kinds' icons, the Standard badge, each tab's empty state and the launcher line), each page's body in a chunk of its own; it registers `tm.report` with its first host | lazy, through `import()` |
| `@tellma/core/report-studio` | The report studio, a stored report's definition in a dark panel beside its preview, the details host's body in both modes: `TmReportStudio`, the stored reports' create hatch at `/{t}/reports/new` (with `?root=` and `?clone=`), and `TmReportStudioPage`, the edit page at `/{t}/reports/{id}/studio` with its own draft key; the definition column (with the parameter cards), the item editor and the preview each load in a chunk of their own, and the checks in another at idle. It registers `tm.studio` with its first studio | lazy, through `import()`, when a route opens |
| `@tellma/core/sharing` | The sharing dialogs a shareable entity's actions declare through the primary's `tmShareDialog()` and `tmTransferDialog()`: `TmShareDialog`, which reads a row's grants and audience, stages user grants, role grants and the Everyone grant, warns who among them can't read the data, lists who can see the row and why (confirmed viewers only, and says so, when a grant's filter depends on the viewer), and saves at most one `share` and one `publish`, its body in a chunk of its own; and `TmTransferDialog`, Change owner's one field of active individual members. It loads none of `@tellma/core/reports` | lazy, through `import()`, when a dialog opens |
| `@tellma/core/leader` | The leader election of the routed tenant over a Web Lock, and the leader tab's work: its realtime connection, the relay of hub events, the leader documents' reads and the polls of degraded mode; the app loads it with `import()` after its first render, and `TmLeader` reports what it decides | lazy, through `import()` after first render |
| `@tellma/core/realtime` | The leader tab's realtime connection to its tenant's hub over `@microsoft/signalr`, which nothing else imports, with its own reconnect loop; platform-internal | lazy, through `import()` once a tab leads |
| `@tellma/core/updates` | The app's updates through its service worker (`TmUpdates`): the worker's registration through the `tellma` Trusted Types policy, the update checks, the reload into a new version, the update banner, and the toast of a press whose code an update removed; the app loads it with `import()` after its first render, and the HTTP layer's update check loads it on demand | lazy, through `import()` after first render |
| `@tellma/core/errors` | Error presentation: `TmErrorPresenter`, whose one table turns a `TmApiError` into an error view, and which shows a write's or an action's error in the shared 5xx or 400 dialog, asks before a step-up, and handles a tenant that is gone or suspended; `tm-error-state` (`TmErrorState`), the inline state a page renders for a failed read | lazy, through `import()` with the first error presented |
| `@tellma/core/support` | The support tools: the Diagnostics panel (`tm-diagnostics`, `TmDiagnosticsPanel`: the builds, the tenant, the tab and its connection, the recent requests with their references, Copy diagnostics, the diagnostic file and Report a problem), the support dialog (`TmSupportDialog`: Compose with the message, the diagnostic information and the screenshot, the page-data box and the warning; Download only; Sending; Sent; Failed with Try again), the screenshot (`TmScreenCapture`: one frame of the shared screen, or an attached image, each within 8 MiB, behind the `TM_DISPLAY_MEDIA` seam) the support dump (`tmBuildSupportDump`, `tmDownloadSupportDump`, `tmSupportDumpFileName`), which `TmSupport` loads on first use, and the Support requests details layout (`TmSupportRequestDetails`, with `tm-support-dump-summary`) | lazy, through `import()` by `TmSupport` and the Support requests declaration |
| `@tellma/core/config-check` | `tmCheckAppConfig`, the check of an app's configuration against the client metadata, which the build runs in Node and a development app at startup, and `tmCheckEntityDeclaration`, the check of one entity declaration against the Entities chunk | lazy |
| `@tellma/core/error-paths` | `tmSplitErrorPath` and `tmWalkErrorPath`, the server's error paths onto a Signal Forms tree, which an entity action's dialog and the details page's save land their errors by; and, internal, whether a failed save may have gone through, which the save and the error presenter ask | with the code that imports it |
| `@tellma/core/search-normalize` | `tmSearchNormalize`, the one text folding the launcher, the shortcuts filter, the field tree and the reports list match with | with the code that imports it |
| `@tellma/core/private` | Wiring shared by the platform's own entry points and packages, such as the page action id and label key of an entity's own action, which the details page and the search page's selection bar share, and the names of a multilingual group's slots, which the report studio, the reports and the dashboards share; no API goldens, no stability guarantee, never imported by app code | with the code that imports it |
| `@tellma/core/page-names` | The names pins and recently visited pages show in place of the titles they stored, so they follow the active language (`ɵtmPageNames`), which the shell and recents share; no API goldens, no stability guarantee, never imported by app code | with the code that imports it |

The other entry points of the framework arrive with the features they hold, each in the folder of
its name. The package also ships plain assets: `boot/tm-boot.template.js`, the boot script's
template, `styles.css`, the app's global stylesheet, which a distribution's `src/styles.css`
imports first (the tokens, the Latin fonts, the directive stylesheets, `styles/tm-frame.css`, the
shell frame's root variables and grid, `styles/tm-search.css`, the search page's view-toggle
stand-in, which the page draws before the toggle's code loads, `styles/tm-me.css`, My settings'
frame, which the hub and the route host's `me` skeleton both draw with, `styles/tm-page-skeleton.css`,
the route skeletons' boxes, and `styles/tm-boot-page.css`, the boot page's styles), and the default brand files `brand/{wordmark,mark}-on-{dark,light}.svg`.

The platform's icon names live in `src/icons/platform-icons.ts`, which `provideTellma` registers
before each feature's `icons`: the names the first frame draws, and no others. A lazy entry point
registers the names it draws from its own chunk instead, before it renders, each name only when the
app has not registered it, so a feature's own icon wins: the launcher's in `/shell`, the tray's
`inbox` in `/attention`, and the tiles' states and the recent pages' launcher icons in
`/dashboards`. A distribution that draws another of Lucide's names registers it in its feature's
`icons`.

The brand files are the Tellma logo: the wordmark, and the mark (the wordmark's round "a" with its
teal dot), each in ink for light backgrounds and in white for dark ones. They are cleaned from the
logo's SVG exports: one `<path>` per glyph with its fill, no clip paths, ids or editor metadata,
so two of them inline on one page cannot clash. The app renders them inline and gives them their
accessible name. `tellma-client build` copies each to `brand/` in the output unless the
distribution's `public/brand/` has a file of the same name. It also reads each file's `viewBox` and
defines its ratio for the app's code; the shell frame writes them on the root element as
`--tm-brand-<name>` (such as `--tm-brand-wordmark-on-dark: 3.5384615384615383`, the viewBox's
width over its height), and every image of a brand file takes its width from its height times that
ratio, so its box is final whether its file has loaded, is still loading or failed.

## Boot

Before Angular starts, a blocking classic script, `tm-boot.js`, decides the session, the language,
the direction, the theme and the launch target with no network. Its logic is the pure function
`tmBoot(env)` in `src/boot/`, over an injected environment; `src/boot/tm-boot.script.ts` calls it
with the real globals. The package build bundles that entry with esbuild (one IIFE, ES2017, so a
browser too old for the app still parses it and shows the unsupported page) into
`boot/tm-boot.template.js`, generated and not checked in. Its first statement is
`var TM_BOOT=/*TM_BOOT*/null;`: a distribution's build replaces the marker with its boot
configuration (the offered languages and each one's boot strings, which Core's resources carry as
`Boot_*`) and serves the result as `tm-boot.js`, the first script of `index.html`. Rendered with
the platform's English strings, which every distribution embeds as the fallback, it stays within
3 KB gzipped, and each further string table may add 0.4 KB; a test in `client/tools/tests/` holds
English-only, English and Arabic, and Arabic-only configurations to that budget.

In order, the script:

1. shows the boot page (`unsupported`) when `navigator.locks`, `BroadcastChannel` or IndexedDB is
   missing;
2. runs `/signed-out` with no session;
3. without a valid profile cookie: shows the boot page when cookies are off (`cookies`) or when a
   sign-in came back without a session less than 60 s ago (`sign-in-failed`); deletes an expired
   user's stored data (their key range in `tm-app` and the `tm-images-v1` cache, in a 1 s box,
   never creating the database) after clearing the boot record's user; then writes the sign-in mark
   (`sessionStorage['tm.login']`) and leaves for `/bff/login`;
4. with one: consumes the mark, restores the fragment no server hop returns, decides warm or cold
   against the boot record (`localStorage['tm.boot']`), picks the language, rewrites a warm `/` to
   the last tenant, and works out whether the entry is automatic.

It sets `<html lang dir data-theme>` and the title before the first paint, and leaves its decision
on `window.__tmBoot`, which the app reads once. The boot page is built with DOM calls only, so a
Trusted Types policy needs nothing, inside `<tm-app>`.

The profile cookie parser, the sign-in mark and the boot record are shared by the script and the
app, so both agree on what counts as a session. The client store's frozen layout
(`src/state/store/`) is pinned by `tm-store-layout-vectors.json`, which the expiry delete and the
client store test against.

## Session and launch

`TmSession` starts as the user the boot script read from the profile cookie, and reads the cookie
again on every `check()`, never the network: `same`, `missing` (the expiry path) or `changed` (the changed-user path, which restarts
the app at `/`). `tmSessionGuard` runs the check on every route but `/signed-out`. `signIn()` writes
the sign-in mark and leaves for `/bff/login` in the document's language; a step-up adds
`acr_values` and `max_age`. After a sign-in it consumes the mark the boot script reported: it
reports an expiry that led there and drops a previous user's drafts, and tells the user's other
tabs that the session started.

The paths beyond the tab's own state reach every tab of the user over the tab bus. The primary
holds the session's state (`active`, `expired` or `signing-out`), the expiry's first step (the
state turns `expired` at once, after the expiry is reported and flushed) and the routing of the
other tabs' session messages; the flows themselves are a chunk of their own, which loads after the
first render. A chunk that cannot load falls back to what the boot script does: an expiry or a
session signed out elsewhere deletes the stale cookie and reloads into the boot's expiry branch
(or, with a newer session's cookie there, keeps it and reloads under it), and a changed user
restarts the app at `/`.

- **Sign-out** (`TmSession.signOut()`) shows the busy overlay in the click's frame, asks every
  tab of the user for its unsaved drafts and running saves (`drafts.query`, 300 ms to answer),
  and waits up to 60 s while any tab saves, saying so. With nothing at risk it signs out with no
  question; otherwise it asks once, and a confirmed sign-out never asks again. It reports and
  flushes the sign-out, turns every tab `signing-out`, writes `/bff/logout`, runs the session
  clean-up (every user's stored data, every other `tm` store but the store's database and the
  boot record, the boot record's user and last tenant, and the user's drafts), tells the other
  tabs, which follow to `/signed-out`, and follows the identity server's sign-out. A failed
  sign-out restores the session and says so in a sticky toast; the other tabs lift their overlay
  after 15 s. A logout the server refuses because the session had ended waits as the expiry below
  does: it counts as signed out when no newer session came, and as failed when one did.
- **The expiry path** runs the same clean-up but keeps the drafts and the boot record's user and
  last tenant, deletes the stale cookie, tells the other tabs, and shows the session-ended alert
  dialog in every tab, whose only way on is Sign in. When the server refused a session the cookie
  still names, the dialog shows at once and the rest waits up to 5 s for the cookie of a sign-in
  under way in another tab, which ends the old session before its answer arrives; pressing Sign in
  ends the wait. A page closed during the wait deletes the stale cookie, so the next launch does the
  clean-up; one kept in the back-forward cache deletes nothing. An expiry within a minute of coming
  back from a sign-in shows the sign-in-failed boot page instead, so a server that keeps refusing
  fresh sessions cannot loop the tab through sign-ins. A clean-up sweep cut short (1 s), failed or
  unable to reach the disk clears the boot record's user, so the next launch sweeps again.
- **A changed user** drops the previous user's drafts, tells the other tabs and restarts at `/`.
- **Signed out elsewhere**, which the leader tab hears from the hub, cleans up for every tab and
  sends them all to `/signed-out`.
- **A newer session wins.** Each path names the session it ends. Once the cookie names another, the
  path deletes nothing more and tells no tab: the same user's tab reloads under the new session with
  its drafts, and another user's sign-in takes the changed-user path. When a running save makes the
  browser ask about the reload and the user stays, the tab still follows later session messages.
- **Re-checks** run the cookie check when the tab comes into view and when it returns from the
  back-forward cache.

`TmLaunch` holds the tenant this document entered without the user choosing it, seeded from the
boot script and set by the launch redirect; it ends at the tenant's first 2xx, at a route into
another tenant, or when a `404 tenant-not-found` takes it. `tmSingleLiveTenant` is the
single-membership rule, run over `src/launch/launch-landing-vectors.json`, which the server's
landing test links too.

`src/reports/report-document.schema.json` is the JSON Schema of a stored report's definition
document, exported by the server from the records that bind it and checked in by its schema test.
The client's report types are checked against it; nothing imports it at run time.

### Reports

A report runs in `tm-report-host` from `@tellma/core/reports`, under one of four modes: `page`,
`card` on a details page, `widget` on a dashboard, and `assistant`. The `report` input is a
stored report (`{ id }`), a coded report (`{ key }`) or an inline one (`tmInlineReport(name,
report)`). The host sends one run per change of its arguments, page or refresh, and aborts the
run a newer one supersedes. Argument keys match ignoring case, as the server matches them, and a
bound value wins over a supplied one however either is spelled. A widget's runs go at the low
priority; Export never does, and it sends the shown result's arguments. A list pages by 200 rows
and a summary by 1,000, each with its count; a stored report whose kind the host does not know
yet asks for a summary's page, so its first run shows a summary's totals and a list's count, and
the pager and Refresh then keep the size of the page it shows until an argument changes. A
coded report calls its route with the arguments in camelCase, or its patch's `run`, and shows its
one page whole. A coded report's own `component` takes the renderer's place inside the host's
skeleton and states; one with neither a route nor a `run` fetches its own data with the host's
`signal()`, which aborts on `run()`, on an argument change and on leaving. A coded `run` and such
a component (through the host's `background()`) learn whether a run is a background one, so a
dashboard's scheduled refresh renews no session. Naming another report drops the supplied
arguments, the held result, the failure, the notice and a pivot's expansion. A new document for
the same inline report (an unnamed one is the same report for the host's life) runs again over
them, reloading its held result. A list's navigation cells link to their targets; a summary's
keys never do.

`refresh` chooses how a run over a held result looks: `spinner` dims the output under a thin bar
that stays at least 250 ms and holds across a superseded run; `silent` refreshes in the
background, keeps the output on a failure and marks it stale in the footer, but clears it on
`forbidden` or `not-found`; the stale marker's tooltip quotes the failed refresh's trace id. A
required parameter with neither a value nor a default waits for it, and a card on a record being
created shows "Available after saving" for a bound null. Outside a widget the footer is one line
of a fixed height in every state, so the output's box never changes height. A language switch
relabels the output without a run; a result the server marked `localized`, because the report reads
or orders by a name in the reader's language, runs again from its first page. Each run records a
`tm.report.run` timing, and a list row that opens its record a sampled `tm.report.open-record`
event. The Arabic of `tm.report` is in `@tellma/locale-ar/reports-strings`.

The parameter bar shows the parameters no `parameters` input binds, each in the field its type
takes: an entity picker for a navigation, a select for a choice or a Bool (Any, Yes, No), a date
picker for a date, a number or a text field. Above `sm` a field commits on a pick, on Enter or on
leaving it, and each commit runs at once; below `sm` the bar is a Parameters button with a
summary of the supplied values, whose drawer holds its fields' changes until Apply commits them
together. A field left to its default shows the run's value hinted "Default", a required one
with no default is marked Required, and Reset drops every supplied value. A value the server
refuses (`Report.ArgumentInvalid`) marks its field and the host waits; Fill in focuses the first
field a run waits for, opening the drawer below `sm`. The bar, its drawer and the fields'
editors load in chunks of their own; the report page loads the bar with its own code, so a band
whose parameters are known draws with the page's first frame. Until its editor's code lands, a
field holds its place with its label's line and a box of the size its form field takes.

In page mode the arguments are in the address, one `p.<key>` query parameter each beside the
others, in the declared spelling and order (`tmReportArgsToUrl` writes them, `tmReportArgsFromUrl`
reads them). Each commit and each run's echo rewrites them, replacing the history entry. A page
opens over the address's arguments when it has any `p.*` key, and those define every argument;
else over its page state's; else over the report's remembered values, the preference
`report.<id|key>.params`, which keeps the last committed value of each parameter with no
default; else over none. A link to the page with other `p.*` arguments applies them as its own
and leaves the remembered values alone; one with none, such as the report's own link in the menu
or a fragment, keeps the arguments and writes them back to the address. Until a stored report's
parameters are known, its page sends the address's text as it is and the server parses it. The
page state remembers the shown result with the arguments it answers, its page, scroll, pivot
expansion, column widths and table view; going back restores them with no run when the address
names those arguments, unless the result is over five minutes old or a write marked it stale,
and a stored report changed since discards them and runs afresh from the first row. A page left
while a commit's run is in flight, or after it failed or was cancelled, remembers the result it
showed under the arguments that result answers, so going back to the committed address runs
again.

A pivot shows its cube on `tm-pivot`: members labelled as the report formats them, siblings of a
navigation or a text term by label with the parent's own rows first and "(None)" last, every
subtotal the server's, and its first expansion from each dimension's `expand`. A dimension is
named by its axis and its position on it, as the server numbers each axis from 0. Member ids name
one cube's members: a run with other arguments returns to the first expansion, and a refresh with
the same arguments carries the expansion to the new cube by each member's identity. A chart lays its
rows out for `tm-chart`, each member once in the order it first appears, with the type and
options its layout or a studio's overlay names; the host starts loading the chart engine as soon
as it knows its report is a chart, and records a `tm.report.engine-loaded` timing when it can
tell whether the engine's scripts came from the cache. A summary
row, a pivot value cell, a chart point, a chart table's row and a card drill through to
`/{t}/list/{segment}#d=…`: the result's bound filter, each member's condition and the measure's,
built through `tmQx`, never by concatenation. Under `leavesOnly` only leaf cells and summary rows
drill. The host emits `drill`, whose listener may prevent the navigation, and in the assistant it
only emits; otherwise it navigates with the source page and the chips in the history entry's
state, or opens a new tab with Mod. A filter longer than the list's limit is refused in the
notice strip. Export downloads the shown result's workbook in the tab under the Exporting… toast,
with its progress and Cancel; a list or a summary whose count is capped, or whose download meets
the server's row limit, exports in the background, which the bell tracks. Each drill and each
export records an event. Their strings are `tm.reportOutput`, registered with their first use.

`stateScope` keys a host's memory apart from another placement of the same report on the page.
`@tellma/core-testing` has `TmReportHostHarness` and `tmReportResultFixture`, which lays a result
out as the server does, a pivot's cube and a chart's layout included.

### The report studio

`@tellma/core/report-studio` builds a stored report. A new one opens at `/{t}/reports/new` as the
stored reports' create hatch, with `?root=` preselecting a readable root (where the report starts,
so the page opens with no unsaved changes) and `?clone=` naming the copy "Copy of …"; its first
save lands on `/{t}/reports/{id}/studio`, the edit page, with the snapshot remembered, so the
landing reads nothing and runs nothing and the host says "Report saved." in place of its "Saved",
and the studio carries the create's workspace over, keyed by tenant and id: the panel's width, the
collapsed columns, each report type's terms, the open item and the shown preview. The edit page is
a `tm-details-page` with the studio as its hatch, the compact header, the reports page's crumb
("Reports", known before the record lands) and a draft under
`TmDrafts.key(t, 'core.Report/studio', id)`, apart from the report page's. It enters edit mode
quietly whenever the user may edit the report, and again after Save; Cancel discards the edit and
goes back to the report's own page (`tm-details-page`'s `cancelUrl`), as leaving an edit does on
any details page: through Back when the studio opened from that page, so no second entry of it is
left in history, else in place of the studio's entry; should the way be refused, the report stays
in the studio in view mode; a
report the user may not edit shows read-only: the same panel, whose terms, expressions, parameters
and settings are there to read, reach by keyboard, search and copy, with every control read-only or
disabled and nothing to drag, under a notice that says why and a "Save a copy" link to the create
hatch with `?clone=` when the user may create a report.

From `md` the panel and the preview sit side by side across a `tm-splitter`; below, a segmented
control switches between them. The panel's two columns, the fields and the definition, each
collapse to a rail. The fields column holds the Root select, the readable stacks and child
surfaces by plural label (changing it with terms asks first, and clears the paths and expressions
while keeping the parameters, Top, a pivot's totals and a chart's type, order and options), over
a `tm-path-picker` with date parts. A field is dragged into a term list or a filter, or added by
Enter through the "Add to" menu of the report type's targets that take it; a double-click does the
same on a field with nothing under it, and opens one that has, such as a name of several languages:
measure lists never take a date part, and add a number as its sum and anything else as its count;
the attributes take the single row dimension's own paths. The definition column holds the report
type, whose switch keeps each type's terms for the session while `definitionJson` holds the active
type's block alone; General (the title and description in each content slot, the default title as
the placeholder, and the code under More); a card per parameter the expressions name, in order of
appearance; the filter and the having; and each type's sections, with their term lists on
`tm-reorder-list`, order items, Top, the totals switches (a summary's unavailable, with its
reason, until a column aggregates, and turned off when the last one goes), a chart's type, options
and order, and the drill-through columns. An item's editor, below its list, edits its expression,
its label in each slot, its display and format with the preview's resolved values as placeholders
(the preview's column that names the term's own path or expression, so a term changed since the
run reads none), a String or Bool term's Labels table (with Fill from preview, up to 100 labels)
or its property's named enum (shown by default for a path to an enum property), and a dimension's order, auto-expand and tree (both on by default, stored only when
turned off); a change of the display or the expression drops the format members it no longer
shows. The preview is a `tm-report-host` over an unnamed inline report.

The checks load in a chunk of their own once the browser is idle, or at the first edit when that
comes first. On every keystroke they run the
lexer and the structural rules the save's validator applies (the term counts, paths, trees, Top,
a chart's dimensions and measure, the order items' columns, and the parameters' keys and count),
under the validator's own codes and pointers. One Queryex draft checks every expression of the
report together: the filter, the having, the order expressions, the pivot's measures and a
totalled summary's as `measures` (so a measure that cannot be rolled up shows `QX4010`), and the
other terms as `select`, each term's span mapped back to it by the offsets it was joined at. A
parameter card shows the type the check inferred as a tag, or a warning-toned pick when the uses
leave it open or disagree; a picked type goes with every check, the open item's included. The
card also holds Required, the label per slot, the Default, the display and format for the type,
and the compared entity, or an entity to pick for a number. A Default of a whole year, quarter,
day or week proposes the `integer` display without grouping, and a comparison with an enum
property proposes its named labels. A name no expression holds any more keeps its settings for
the session, unsaved, and a create's first save hands those settings to the edit studio. A name the
expressions use that the list lacks counts toward the limit, and its key is checked where it is
first used. A preview's or a save's `422` maps by its `pointer`: to a term, a span, a parameter
card, or General for any pointer the panel shows nowhere else, such as the totals. A problem with
a term still to be added, such as a chart's missing measure, focuses its section, else the fields. The problems show as an error badge in the top row, whose list
focuses each problem's source, its span selected, and each section's heading shows its count.
Auto-preview is on unless the author turns it off. The preview then runs 600 ms after the last
edit that leaves it stale, once no problem is left, and a query edit stops the run it outdates. A
presentation edit (a label, display, format, expansion, or a chart's options or type with the same
dimension count) re-renders the held result through the host's `overlay`, with no request. A
presentation member cleared since the run, such as a label or a format member a new display drops,
leaves the preview stale, since the result's own would show through. While a run loads, the held
result keeps the overlay it had. Whenever the preview is stale and no run is pending, a strip says
"Preview is out of date". The
checks also register the `studio` page context, the `studio.preview` action in both modes, the
`studio.share` action on the edit page (in the header's action bar, which opens the share dialog
while the user's grants and the record leave share or publish open; the studio registers it with
Preview before the record lands and keeps it for the page's life, so it never moves: disabled until
the record and the entity model have loaded, then, if the user may neither share nor publish the
report, disabled with the reason, as a permission-disabled action is: the tenant's state, the
missing grant, or the record's refusal; a later read of the record, such as the share dialog's
refresh, leaves it as it was), and General's controls and
`DefinitionJson` as the details host's fields, so a save's error focuses its control. Each run of
the preview records a `tm.studio.preview` timing with its kind, in lower case as every report event
spells it, and its outcome.
Each field added records a `tm.studio.field-added` event, each type switch a
`tm.studio.kind-switched` event with the two kinds in lower case, and a restored draft a
`tm.studio.draft-restored` event. The
Arabic of `tm.studio` is in `@tellma/locale-ar/studio-strings`. `@tellma/core-testing` has
`TmReportStudioHarness`.

## Client state

`TmClientStore` (`src/state/store/`) is the only owner of IndexedDB and of the boot record. One
database, `tm-app`, holds every cached document in one object store, `docs`, keyed `[p, n]`: the
partition's key (`device`, `u:<sub>/`, `u:<sub>/t<tenantId>` or `u:<sub>/s<sessionHandle>`) and the
stored name `<name>@<format>`, whose format comes from `TM_DOC_FORMATS`. A partition is a key
range, so a user's, a tenant's or a session's data goes in one delete, and each build reads and
writes only its own formats' copies, so tabs of two builds run side by side after a deployment.
The layout is frozen: the boot script's expiry delete uses it too, and both test against
`tm-store-layout-vectors.json`.

- **The mirror.** `doc()` returns a signal over this tab's copy, which `readAll` (one readonly
  transaction over the partitions' ranges), `put` and `patch` fill. A tenant's documents read as
  absent unless its `sync` document is within the idle window (the stored distribution's
  `session.idleDays`, else 7 days), and the user's `tenants` and `distribution` once older than it.
- **Writes.** `put` keeps a stored copy saved later; `patch` reads and writes in one readwrite
  transaction, and `undefined` deletes. The cache refresher's internal writes store several
  documents of a partition in one transaction with one `store.changed`, and show a write's result in
  the mirror ahead of the write that stores it. Each commit posts `store.changed` with the stored name, and
  other tabs re-read what they mirror of it. A write is refused with `TmStoreRefusedError`
  (`other-user`, `cookie` or `session`) unless the session is the partition's user's and active.
- **Sweeps.** `session-ended` deletes every user's partitions and the image cache;
  `{ sessionOtherThan }` the user's other sessions; `{ tenant }` one tenant. The device partition,
  which holds only `zone`, survives every sweep. A sweep posts its key prefix, and every tab
  re-reads its mirror under it. A sweep wins over every write called before it, on disk and in the
  mirror; a write called after it lands after the delete. It resolves `true` once its delete
  committed (or nothing is on disk), and `false` when the store runs in memory while a database it
  could not reach may hold documents.
- **The boot step**, `ɵstart(tenantId)`, an initializer of the app's start: it waits for the tab
  bus, sweeps every user when the boot record names none or another user, reads the device, user,
  current session and routed tenant partitions in one readonly transaction (a warm launch's only store access),
  records the user in the boot record (unless its sweep could not reach the disk, so the next launch
  sweeps again), and sweeps the user's other sessions at idle after the first render. It never
  rejects: a storage fault after the open puts the tab in memory, cold.
- **Fallbacks.** A quota refusal drops the write and keeps it in the mirror. When IndexedDB fails to
  open within 3 s, or a transaction fails later for a cause other than the caller's (a lost
  connection, a failing backing store), the store reports it and runs in memory (`mode` is
  `memory`): the write stays in the mirror and reads resolve with what the mirror holds, so no read
  or write rejects for the storage's sake. When local storage refuses, the boot record lives in
  memory. Each reports `tm.store.unavailable` once. A store host marked
  `memory`, as in tests, runs in memory by design and reports nothing. A `versionchange` closes the connection, which reopens on next use.

`TmTabBus` (`src/state/bus/`) carries every cross-tab message over two `BroadcastChannel`s: the
device channel `tm:<slug>` carries the `session.*` messages, which every user of the browser hears,
and the user channel `tm:<slug>:<sub>` the rest. Each message travels in envelope `v: 1` with the
posting tab's id; a tab ignores an unknown version or type and never hears its own posts. The
channels open once the Core chunk names the slug (earlier posts wait for them), close while the
page sits in the back-forward cache, and reopen when it comes back, when the store re-reads every
mirrored document.

**The app's end.** The root services resolve some collaborators through the injector when they use
them, and a destroyed injector throws on every lookup. So a service that defers work, to a frame, an
idle moment, a timer, a microtask or the end of a read, checks `DestroyRef.destroyed` before it
resolves anything:

- The display names' frame flush still runs after the end, and returns without reading.
- The cache refresher's timers stop, and its tenants' syncs and background reads are cancelled.
  After the end it arms no timer and knows no partition, so a late `adopt`, `refresh` or `observe`
  does nothing.
- The preferences send no flush and arm no timer after the end; a write that lands then is dropped
  without a failure.
- The launch cache loads no list whose load the end overtook before its read; a read in flight is
  cancelled with the refresher's background reads. The Entities chunk keeps no model that lands
  after the end.
- The locale write's timers stop. A write that lands after the end is not adopted, an offline
  failure plans no further try, and nothing queued behind it is sent.
- The HTTP layer sends no call made after the end, and no retry whose wait the end overtook; each
  rejects `cancelled`. A call whose answer lands after the end rejects `cancelled` too, because the
  answer can no longer be checked against the session: the launch is not settled and its version
  tags are not reported. So does a call that fails at the network level or times out after the
  end: it plans no retry and does not mark the server unreachable. So does an outdated-client
  refusal whose verdict the end overtook, while its build rules loaded or the worker's update check
  ran, without its verdict event. Version tags due one
  task after an answer are dropped if the app ends in between. A write cancelled this way was
  still sent, and it may have completed on the server.
- The reachability probe arms nothing after the end: its timer stops, and a probe in flight at the
  end that fails is the last one.

### Sync and the launch documents

`TmCacheRefresher` (`src/state/sync/`) is the one path to `client/sync`, which answers a tenant's
`settings`, `me`, `tenant` and lists' tags by the tags the tab holds. `provideTellma` makes it the
HTTP layer's cache seam, so every response's version-tags header reaches `observe`.

- **`observe(t, tags, trigger)`** syncs when a reported `settings`, `preferences`, `permissions` or
  `entities` tag differs from the held one; a list's tag only marks the held list stale.
- **`refresh(t, docs, trigger)`** syncs unless a sync sent after the call made it needless (a
  `sync.at` ahead of the clock, which was set back since, counts as unknown); `['access']` ends
  early while the held envelope's `validUntil` is ahead, and holds no `permissions` tag so the
  server decides the grants; `['entities']` and a list's `['entity:<Name>']` hold no composite, so
  the answer reports every list's tag, and a list's call ends early once its tag is known; a
  `cold` call ends early once `settings`, `me` and `tenant` are all present. It rejects only for
  `cold`.
- **A run.** Calls join the tenant's pending run (a `cold` call makes it cold). The run queues on
  the Web Lock `tm:<slug>:<sub>:<t>:sync`, re-reads `settings`, `me`, `tenant` and `sync`, and ends
  there when every joined call is needless; otherwise it waits out a 2 s throttle since the tenant's
  last sync in any tab (2 s at most), then sends one background read (a cold one goes in the
  foreground, which renews the session; the server never stamps activity for `client/sync`) and
  stores the answer in one transaction, `sync.at` being the send time. A list the server calls stale while the held tags
  say otherwise loses its tag and the composite, so the next sync reports every list's.
- **`adopt(t, docs)`** stores a write's own results (a settings save, a profile save, a preferences
  or locale write) as server truth: the tab shows them at once and the store writes them under the
  sync lock, so the write's own header finds its tags held. A sync stored in between keeps them
  shown: the store makes the adoption's change again on the sync's copy.
- **The boundary.** At the routed tenant's `validUntil`, plus a 0-2 s jitter and only while the page
  is visible, the refresher runs `refresh(['access'], 'boundary')`; a boundary the server keeps (a
  clock running ahead) backs off from 30 s, doubling to 10 min.
- **Failures.** `tenant-not-found` and `tenant-unavailable` go to the error presenter seam, even from
  a background sync; a cancel, a session end and an outdated client are left to their owners;
  anything else is reported as `tm.sync.failed`. Leaving the tenant or the page aborts its syncs,
  and a call after that starts a new one.
  Each sync records `tm.sync.completed` with its trigger and what it changed.

`TmLaunchCache` (`src/state/launch/`) serves what the chrome renders from: the routed tenant's
`docs` (`settings`, `me`, `tenant`) and `warm` (all three present), the user's `tenants` and the
distribution's facts. Entering a tenant reads its partition once and runs a cold sync when a launch
document is missing; a failed entry rejects, and every entry after one settles checks the
documents again. `entitySet(name)` reads an entity's whole list: its first read while the list is
absent or stale loads `{segment}/all` (a sync first when the tab holds no tag for it, unless a sync
in flight reports it), and a stale list keeps serving until the newer one
lands. A refused list stores nothing and is tried again once the caller's grants move. The user's
tenants and the distribution are read again in the background once per launch, at idle, and the
tenants on every tenantless route.

### Preferences

`TmPreferences` (`src/state/prefs/`) gives pages typed per-tenant preferences, each declared once
with `tmPreferenceKey(key, kind, fallback, validate?)`. In development the declaration checks the
server's key grammar, and the first `get` or `set` checks that the first segment is a platform
segment (`nav`, `search`, `report`, `dashboard`, `home`, `announcements`, `notifications`, `tm`) or
a composed feature's key.

- **Reading.** `get(key)` follows the routed tenant: the overlay (the last value this browser set
  that this tab has seen), else the stored bag `me.preferences`, else the fallback. Values are
  stored as `JSON.stringify`; each distinct string is parsed once, and one that is not JSON, or
  fails `validate`, reads as the fallback with `tm.prefs.invalid { family }`.
- **Setting.** `set` changes the overlay in the same frame, posts `prefs.changed` with the stored
  string, and schedules the flush; a value deep-equal to the fallback deletes the key, and `reset`
  does the same. A stored form over 32 KB is refused before it applies (`tm.prefs.dropped
  too-large`; it throws in development). Outside a tenant, `get` returns the fallback and `set` does
  nothing. Another tab's value replaces the overlay entry and drops this tab's unsent one; while
  this tab's write of the key is in flight, the later value stays dirty and is saved after it, so the
  bag ends on the later choice. An overlay entry ends once the bag holds its string and this tab has
  nothing unsaved for it.
- **Flushing.** Curated keys flush at the end of the task, coalesced; write-behind keys 2 s after
  their last change and at most once per 10 s, at once when the page hides or the stored form
  exceeds 8 KB; `nav.recent` at most every 5 min, the hidden flush included. A flush writes
  `users/me/preferences/set` and `/delete` through `TmApi.write` and adopts each result. On
  `pagehide`, every unsaved key, in-flight ones included, goes through `TmApi.send`, newest first,
  both bodies within 16 KB (`pagehide-cap` drops the rest). The page going hidden after a `pagehide`
  that sent every key flushes nothing, so a closing page sends each waiting key once; after one that
  left keys out, it flushes, and those have a second chance. The keys stay unsaved, since no answer
  to that send is read: a page that lives on saves them when they are due, and flushes as it hides
  again once it was visible, or back from the back/forward cache (`pageshow`).
  Nothing flushes, and `pagehide` sends nothing, while the tenant's stored state is `Frozen`; the
  keys flush once it leaves it.
- **Failures** are silent. `offline`, `unavailable` and `server` keep the keys and retry after 10 s,
  or at once when `TmApi.online` turns true; `read-only` drops them (`read-only`); the bag's key cap
  drops the write (`key-cap`); another validation code drops the keys it names (`rejected`) and saves
  the rest again; a dropped key leaves the overlay and every tab hears its stored string again.

### The tab's memory, drafts and recent pages

`@tellma/core/memory` holds what a tab remembers of its pages beyond the store, and
`@tellma/core/drafts` its unsaved form copies. Each loads with the page hosts that use it, not with
the app. They are two entry points because an app's bundler places the code its routes use from
one entry point in chunks that every route importing that entry point loads: in one entry point,
the details page's drafts would load with the search page, which keeps none. The size gate's
static-graph check (`"tellma".staticGraphExcludes`) proves that neither the primary nor `/search`
reaches `/drafts` through static imports. The drafts' storage and keys stay in the primary
(`src/state/memory/tm-draft-keys.ts`), since the session's sign-in sweep removes a previous user's
drafts.

- **`TmPageState`** remembers, in memory, up to 20 pages' state by canonical path
  (`tmPageStateKey`), least recently used out first. `markStale({ tenantId, entity? })` marks the
  pages `TmUrls.describe` maps to the entity (a hatch's extra segment maps by its host), or every page
  of the tenant; a move of the tenant's held `permissions` tag does the same, and a change of its
  languages forgets the tenant's pages. `remember(key, state, { keepStale: true })` keeps a stale
  mark a write set while the page was away.
- **`TmTreeExpansion`** keeps a tree page's expanded ids in the session partition's `tree:<page>`,
  oldest first and at most 500, written 250 ms after the last change; each write carries only the
  changes no earlier write has in flight, and settles only its own. The boot step reads the
  session partition with the others, so a tree's first load finds them.
- **`TmDrafts`** (in `@tellma/core/drafts`) keeps unsaved form copies in session storage under
  `tm.draft:<sub>:<t>:<entity>:<id>`, as `{ v: 1, at, data }`: written 300 ms after the last save and
  at once when the page hides, refused for another user's key, and counted in `dirtyCount`. With no
  draft held, it still answers a sign-out's question as unsaved while the page or an open dialog says
  it is `dirty`, as while a picked file uploads. A full
  storage moves this tab's oldest other drafts into memory and retries once; failing that, the draft
  lives in memory (`tm.drafts.quota-exceeded`).

`@tellma/core/recents` holds **`TmRecents`**, which lists the routed tenant's ten most recent pages
from the write-behind key `nav.recent`. The app loads it with `import()` after its first render.
A visit is a search, report, dashboard, settings, access or custom page, not the drill-through
list (route template `/:t/list/:segment`), whose context (`TmPageContexts.current`) stays current
for 2 s while visible; the visit stores the router's path and the context's kind and title. A
stored page takes the title and icon of the launcher entry at its URL from `TmNavigation`, and the
list keeps only the pages whose URL `TmNavigation.resolve` finds `ok`; the access filter runs on
read.

**The dump.** The support host chunk builds the state's support-dump section (`state`, typed
`ɵTmStateDumpSection`): the mirrored documents' partition kinds, stored names and tags, the last
sync, the unsaved preference, draft and page-state keys, never a value, and whether the tab leads
with the hub's status as it sees it. On a tenant's routes, the keys are that tenant's and those of
no tenant. The builder lives in that lazy chunk alone, so the first frame does not carry it. The
preferences, the drafts and the page
state report their keys to it through `ɵTM_STATE_PARTS` when they are created, so reading the
section creates none of them, and a tab that never loaded `@tellma/core/drafts` reports no drafts.

### The leader tab

One tab per tenant per browser leads: it holds the tenant's realtime connection and relays its
events to the other tabs, and it alone refreshes the leader documents. `TmLeader` (in the primary)
tells every tab whether it leads (`isLeader`), the leader's connection as it last reported it
(`hubStatus`: the state, since when, and whether the leader is visible) and the tenant's hub events
by name (`events(name)`), whichever tab received them. The election itself is
`@tellma/core/leader`'s, which the startup loads with `import()` after the first render;
`provideTellmaStateTesting()` replaces the loader, so a test app has no election and every tab
follows.

A load that no press asks for recovers by itself: the entry points the startup loads after the first
render (`/leader`, `/updates` and `/recents`) and the leader's `/realtime`. One attempt at a time, it
is tried again after 2 s, then after waits that double to 5 minutes, each ±20 %, and at once when the
server becomes reachable, when a navigation ends (the startup's entry points) or when a follower
probes (`/realtime`). With no server in reach nothing is tried again until it is back; only the first
load runs then, since the service worker may hold the file. A failure that repeats is reported once,
until one of another kind follows it, and nothing is reported once the app or the leadership ends. Until `/leader` loads, the tab holds no lock and does
not poll, and its `hubStatus` stays `connecting`; while `/realtime` recovers, the hub counts as down,
so the status line says that live updates are paused, and the leader polls after a minute.

A retry can recover a lost entry point, but not everything. Browsers keep a module that failed to
load as failed at its address for the life of the document (Chromium, Firefox and WebKit alike), so
the retry imports the same file under an address with a fragment, which reaches the network, the HTTP
cache and the service worker as the file's own. A lost file that the entry point itself imports
cannot be recovered, since the entry point names it by the address that failed: only a new document
helps, and the attempts go on failing until then. A page's own chunk is not retried in place: its
Try again loads the document again (see "Bootstrap, routes and URLs").

- **Election.** While a tab shows tenant `t` to an active session, it queues on the exclusive Web
  Lock `tm:<slug>:<sub>:<t>:hub`, and the holder leads (`tm.realtime.leader-acquired { how }`).
  Leaving the tenant, `pagehide`, `freeze` and a session that is no longer active release the lock
  or abort the queued request (`tm.realtime.leader-released { why }`); `pageshow` and `resume`
  queue again. The browser hands the lock to the next queued tab when the leader closes, crashes
  or is discarded, so the healthy case runs no timer. Where the page has no Web Locks, each tab
  leads alone.
- **Probes and steals.** A follower probes the leader (`leader.probe`, answered by `hub.status`)
  when it starts and when it is shown, and every minute while visible if the leader's hub is not
  connected or a leader document asks for polling. Only a visible follower steals the lock: from a
  leader that has not answered within 5 s, or from a hidden one whose hub has been down for over
  30 s; never from a visible leader, nor from one whose realtime is off. It waits a random 0–2 s
  first, and steals only if the holder is still the one it probed; a new holder gets a new probe.
- **The leader's work.** On election it reports `connecting`, revalidates the tenant and reads every
  leader document. It connects the hub when the tenant facts say `realtime`, and reports the
  connection's states to every tab; after every connect it catches up the same way. It relays every
  event of its tenant on the bus; an event this build lists in the Core chunk's `clientEvents` reaches
  `TmLeader.events`, in every tab, and the leader acts on it: `cache.changed` goes to the cache
  refresher, and a leader document's event re-reads the document, coalesced over 250 ms, one read in
  flight and one queued at most. A read's stored copy is stamped with the time it was sent, so it
  never replaces a later copy. A refusal or the end of the user's access stops the connection, and a
  background sync decides what follows: the first sync that lands afterwards, the leader's own or a
  later one such as a poll's, starts the connection again, unless it turns realtime off. When the
  server ends the user's access to the tenant, every follower that hears the relayed event syncs
  too; when it ends the session, the leader signs every tab out.
- **The connection.** `@tellma/core/realtime` holds it, and the leader loads it with `import()` once
  it leads, so the SignalR client never reaches a follower. It negotiates at `/{t}/hub` with the
  session cookie, the tab's user check before every request, the JSON protocol and the library's
  transports in its own order, with the server's timeout at 30 s and the keep-alive at 15 s. The
  library reconnects nothing itself: each attempt is a fresh connection. The first start goes at
  once; after a drop or a failed start, the first attempt goes at once too, then after 2 s, 10 s
  and 30 s, then doubling to 5 minutes, each but the first with ±20 % jitter, and the count starts
  over after a minute connected. A probe or the server becoming reachable cuts
  a wait short; while the server is unreachable it waits in `offline`. An attempt that has not
  connected in 100 s is abandoned, and a stop aborts the requests in flight and settles within 5 s,
  so a hung negotiate or transport never holds anything up. Only a negotiate refused with 401, 403
  or 404, a failed user check (reported as 401) and the server's `session.ended` stop it, and after
  `session-replaced` the leader starts it again once the new session's cookie is here; it never
  gives up on a network error, a 429 or a 5xx. It reports `tm.realtime.connected { attempt }` with
  its timing, `tm.realtime.disconnected { reason }` and `tm.realtime.refused { status }`, and the
  library's warnings and errors as errors from `tm-hub`. In a test, `provideTellmaStateTesting()`
  puts `TmFakeHub` in its place.
- **Degraded mode.** With realtime off, or a hub that has not connected for a minute, the leader
  polls (`tm.realtime.polling { cause }`): a sync of the tenant and a read of every leader document,
  each at most once a minute, while the leader is visible or a visible follower's probe asks. A
  leader document whose stored copy passes its `pollWhile` is re-read the same way while the hub is
  up.

A feature declares a leader document with a `TM_LEADER_DOCUMENTS` multi provider: its stored name,
the route the leader reads it from, the events that re-read it, its client format version, and an
optional `pollWhile`. Every tab reads it from the store; none but the leader fetches it.

`provideTellma` registers the platform's own, `TM_ATTENTION_DOCUMENTS`: `inbox` (`inbox/summary`,
re-read on `inbox.changed` and `job.changed`, and polled while a job is `Pending` or `Running`, so a
lost job event never strands the bell's progress ring) and `assignments` (`assignments/summary`,
re-read on `assignments.changed`). Their client mirrors are `TmInboxSummary` and
`TmAssignmentsSummary`, and `TmLaunchCache.docs.inbox` and `TmLaunchCache.docs.assignments` read
them for the routed tenant, so the bell, the tray and the home lists render warm with no request.
Their formats come from these registrations, not from `TM_DOC_FORMATS`; do not register either name
in `TM_LEADER_DOCUMENTS` elsewhere. Each name is registered once: a second registration of a name
throws in development, and production keeps the first.

## The HTTP layer

Every request the app makes goes through `TmApi`, over `fetch`; an upload, the one call that
reports its progress, goes over `XMLHttpRequest`. A route such as `centers/query` goes to the
routed tenant's API (`/17/api/web/centers/query`), or to the tenant a call names; a route with a
leading `/` is tenantless and sent as is. A tenant route with no tenant throws in development, and so
does any URL that is not a path on this origin (`//host`, `/\host`, a `.` or `..` segment); in
production both reject `server` unsent.

- **Reads** take a signal and are retried: a network failure twice (1 s, then 3 s, ±25 %), a `429`
  and a `503` with `Retry-After` twice after the wait it asks for (capped at 10 s and 30 s), and a
  build mismatch blamed on the server once after 30 s. An abort ends a call or a wait at once. A
  read of a route the Contracts chunk describes but does not list as idempotent throws in
  development and runs once in production.
- **Writes** are never aborted or retried, a write while the browser is offline is not sent, and
  `writesInFlight` counts the unsettled ones.
- **`download`** streams the body, reporting bytes; **`upload`** posts the raw file to
  `/{t}/blobs/{kind}`; **`fetchBlob`** fetches an image's bytes for `tm-image`, revalidating with
  `If-None-Match`; **`send`** is a keepalive `POST` of at most 16 KB whose answer is never read;
  **`fingerprint`** names a route's contract fingerprint for drafts.
- **Every call** carries `Tellma-Client`, `Accept-Language` and a fresh `traceparent`; tenant calls
  add `Tellma-Calendar` and, for described routes, `Tellma-Contract`. Reads may add
  `Tellma-Activity: background` and `Tellma-Priority: low`, writes `Tellma-Confirm`.
- **Past the service worker.** Every call a caller can abort (a read, a download, an upload, a
  blob read), and the `online` probe, carries `ngsw-bypass`, so Angular's worker leaves it to the
  browser. A browser never passes a page's abort on to a fetch the worker relays, so through the
  worker an aborted read would run on at the server; and the worker answers a request that finds
  no network with a `504` of its own, which would read as the server's answer rather than as a
  network failure. A write and a keepalive `send` (telemetry, preferences, the locale), which
  nothing aborts, go through the worker: its relay of a send outlives the page's unload, where
  the page's own request can be cancelled.
- **Around every call** the profile cookie is checked before the send and again on the answer:
  no session runs the expiry path and rejects `unauthenticated`; another user runs the
  changed-user path and rejects `cancelled`, discarding the answer. The sign-out's answer, which
  clears the cookie, is not checked, and a retry is checked again before it is sent. A `401` for a
  session the cookie no longer names ends nothing and rejects `cancelled`. Once the session leaves
  the tab (an expiry or a sign-out) only the sign-out write and sends go out, and the reads,
  downloads, uploads and blob fetches in flight are aborted.
- **A watchdog** ends a call that hangs for 60 s, or 6 min for a long route, as `offline`
  (`outcome-unknown`); a download's watchdog restarts at each chunk, an upload's at each progress
  event.
- **Every refusal** is a `TmApiError` whose `kind` says how the platform presents it, whose `code`
  names the cause and whose `traceId` is the reference support quotes. A `412 client-outdated` or a
  `404 route-not-found` is judged by comparing the server's `Tellma-Build` with the UI version by
  SemVer precedence; when the builds do not say, the worker's update check decides, capped at 3 s.
- **A read refused with a `429`** is retried at most twice, spread out so that callers refused
  together do not return together: after 1 s ± 25 % without a valid `Retry-After`, or after the
  wait it names plus up to 25 %, 10 s at most, so never earlier than the server asked. A
  `Retry-After` over 10 s is not retried: the read rejects with the refusal. No write is ever
  retried.
- **`online`** is false while the browser is offline or after a network failure; a visible tab then
  probes `GET /health/live` every 5 s, backing off to 30 s, until any answer.

Two parts of the layer are chunks of their own, loaded with `import()`, because no first-frame
call needs them: the outdated-client verdict's rules (`tm-api-verdict`), loaded with the first
such answer, which order the builds through `TmAppVersion.compare`, and the file transfers (`tm-api-transfer`), a download's streamed read
and an upload's send, loaded with the first download's answer or the first upload. A verdict whose
chunk cannot load leaves the builds to the worker's update check; a transfer whose chunk cannot load
fails as a network failure would.

`provideTellma` points `tm-image`'s blob fetcher at `TmApi.fetchBlob`, so an image request gets the
user check, the session's headers and the caller's signal, whose reason an aborted fetch rejects
with; under `provideTellmaTesting()`, `TmFakeApi` answers it.

## Service worker updates

`@tellma/core/updates` registers Angular's service worker once the app settles after its first
render, or after 30 s, at the root scope with every update check bypassing the HTTP cache. The CSP
enforces Trusted Types, so the script URL goes through the `tellma` policy, created once per
document, which admits only the same-origin `/ngsw-worker.js`. Angular's worker client runs in an
injector of its own, outside development, whose own registration never runs.

`TmUpdates.check()` answers `ready`, `none`, `failed`, `unreachable` or `disabled` from the
worker's event during the check; a worker that already holds a newer version answers "no new
version" naming it, which reads as `ready`. `update()` checks and reloads into the new version, or
reloads plainly when no worker is in the way. The service checks once the worker is registered, so
a version announced before the entry point loaded still shows, when the tab comes back into view
after an hour hidden, and every 6 hours while visible, reloads at once when the worker's cache is
broken, and shows the update banner, dismissible for its version, while a newer version waits.

## Error presentation

`@tellma/core/errors` holds `TmErrorPresenter`. `describe(error, context)` words an error by one
table: its tone, icon, title and message, the server's items, the reference, the actions, and for
a `forbidden` refusal the permission it needs by its label, with the raw resource and action pair
for support. A page renders a failed read inline with `tm-error-state`. `present(error, context)`
shows a write's or an action's error in the shared 5xx dialog (Try again, or Reload, which gets the
update first and offers Reload anyway from the second failed download; with no worker in the way
it reloads at once, without loading the update service) or the 400 dialog, and
registers the open dialog as an overlay page context. An action known to have committed whose result
was lost (`committed-result-lost`) shows the server's words, that an action succeeded and to refresh, with
Close alone: no context's `retry` runs it again. A save that may have gone through reads as
unconfirmed, with Close alone too: the server could not tell (`commit-unknown`), the answer never
came or could not be read, or a 5xx does not prove that nothing committed. It says to check the
record or, for a create (`create` in the context), the entity's list. An action or a delete that may
have gone through is unconfirmed on the same terms, and says to check before trying again; its
`commit-unknown` shows the server's words. An action that only reads, such as a download, passes
`mutation: false` in the context and keeps Try again. A step-up asks before it signs in again. On
any call, a tenant that is gone sweeps its data and goes to the picker, and a suspended tenant
replaces the shell's main area with the tenant-state page. A cancelled call and an ended session
show nothing.

## Features and the merge rule

A distribution's app is one `provideTellma` call: the emitted metadata loaders, the languages it
ships client strings for, and its features, packs first and the distribution last. Each feature is
plain data. The merge rule unites the features in order after the platform's implicit `core`
feature, and `TM_APP_DECLARATIONS` holds the result:

- each declaration has one key: an entity's name, a page's path, a section's or entry's id, a
  settings tab's category, a coded report's or widget type's key; adding a taken key is a problem;
- a later feature changes an earlier key only through `overrides`, member by member (a member it
  sets replaces the earlier one whole, arrays included), and `hide`, which drops a page, section,
  launcher entry, settings tab or app-bar slot;
- coded reports are the server's: every `tmCodedReport` patch merges into the server's entry of its
  key in feature order, and every entry appears in `TM_APP_DECLARATIONS.reports`, patched or not.

```ts
export const acmeFeature = tmFeature({
  key: 'acme',
  entities: [customers],
  pages: [tmPage('credit-review', { component: () => import('./credit-review'), titleKey: 'Acme_CreditReview' })],
  overrides: [tmOverride('section:administration', { order: 10 })],
  hide: ['entry:core.Role'],
});
```

`tmCheckAppConfig` (in `@tellma/core/config-check`) merges the same features against the emitted
Core and Entities chunks and returns every problem: duplicate and dangling keys, page paths outside
the grammar or on a reserved word, declarations naming what the server lacks, and label
fallbacks, which are warnings. It reads declarations as data and calls no lazy member but the
entities' `lazy` parts, which it loads and checks like the eager members, so it runs in Node and
returns a promise. A caller at an app's startup passes `{ skipLazyParts: true }` to leave the parts
unloaded and check the eager members only. `tmAppConfigOf` takes the config back out of an
`ApplicationConfig`.

## Bootstrap, routes and URLs

`bootstrapTellma(appConfig)` starts the app zoneless in `<tm-app>`, only when the boot script left
`state: 'run'` on `window.__tmBoot`; otherwise its promise never settles. `provideTellma` derives
everything else from the features: the router and its route table, the startup initializers (the
Core chunk, the string packs of the active language and English, the session and the client
store's boot step, none of which waits for the API), the title strategy and the URL serializer,
which serves a path with a trailing slash at its canonical form. After the first render, at idle,
the HTTP layer loads the Contracts chunk, so the first API call does not wait for it.

A navigation whose chunk does not load, such as a shell's, asks the service worker for an update
and shows `client-outdated` or `offline` over the outlet. With no newer version to blame, a
document whose first navigation failed this way, and that is no reload itself, reloads once on its
own (a tab that lands on the signed-out page while the browser clears its cache for the sign-out
loses a fetch of its shell); the reload's own failure shows `offline` and Try again. A Core chunk
or string pack that the startup loses this way, on a page a service worker serves, reloads the
document once in the same way before the boot page's `load-failed` shows.

The route table is fixed: `/` (the launch redirect), `/tenants`, `/signed-out`, and under `/{t}`
the home, `settings`, `me`, `list/{segment}`, `reports/{key}`, the features' pages, and an
entity's search (`/{t}/{segment}`), create (`new`) and details (`/{t}/{segment}/{id}`) pages. The
entity routes match through `TmEntities.bySegment`, so a stack whose declaration has no `details`
page has no details route, and a child entity has a list but no search page. Anything else shows
the not-found page in place, never a redirect. A route into another tenant is created afresh, its
shell and page included; within a tenant the shell stays.

Every page route renders `TmRouteHost`. It draws the page family's skeleton in the navigation's own
frame, loads the page's chunk beside a cold tenant entry's refresh, and creates the page once the
tenant's launch documents are current. A page that names a `securable` the user lacks shows the
forbidden view in place. A chunk that fails to load asks the service worker for an update and
shows `client-outdated` or `offline`. The `client-outdated` view loads `@tellma/core/errors` at
once and renders its `tm-error-state` in its place, whose Reload gets the update first; when that
entry point cannot load, Reload reloads plainly, which no worker is in the way of. The `offline`
view's Try again loads the document again after a module that failed to load, since the module
stays failed for the life of its document, and loads again in place after any other failure; while
the browser is offline it keeps the view and announces that the app is offline.

No reload that follows a module's failure, the user's Try again or the one at startup, may lose
work. One check decides for all of them: a reload is unsafe while a write is in flight, or a page
or an open dialog has unsaved changes, and unknown while an open dialog does not say whether it
holds input (`TmModalRef.unsaved`, or the second argument of an action dialog's `guard`). A page
says it has unsaved changes with `dirty: true` in its page context's `state`, or with the
context's `form`; one that says neither counts as holding nothing, so a custom page with input of
its own must publish it, beside its `tmLeaveGuard`. Unless
it is safe the view stays and a toast says why; the entity picker's modal says it in place, beside
its Close.

A panel, menu or dialog that a press opens, and that has no place on the page to show a view in,
follows the same rule through `ɵtmPressFailure`: the bell's and the tray's panels and their verbs,
the session menu, the marker's and a slot's popover, the pins' overlays, the launcher and its Menu
sheet, the support tools, and a pick of a language or a calendar (see "A language that does not load"). The document loads again once when that loses nothing, and the user
presses again. Otherwise a sticky toast says why: offline, client-outdated, or a reload that could
lose unsaved work. Its action, Reload or Try again, does what the views' does; after an update the
toast is the update service's, which downloads the new version first, as the error dialog does. A preload that fails
stays quiet, whatever it was for: only a press asks. A drawer, a dialog of the shell, the report
studio's definition, preview and checks, and a dashboard's tile show the views in their own place.
Each page gets its own page scope and leave checks, which a
navigation away runs, a move between My settings sections or into another tenant included; a
settings section change keeps the page and runs none. On every page route, the host registers a
default page context of the route's kind, titled as the document is, whose route template names
the entity's segment (`/:t/centers`, `/:t/centers/:id`; the drill-through list keeps
`/:t/list/:segment`): `loading` until the page or an error view renders, then `ready`, or `error`
with the view's code (`forbidden`, `offline`, `client-outdated`) among its errors. A reused route
that shows another entity registers it anew. A page, or its family's host, that registers its own
context replaces it and keeps its actions. After a path change, focus moves to the page's
`[tmPageTitle]`, unless the navigation's state says its page places focus itself. A family's host
that loads its own page holds the move until that page renders (`ɵTmPageFocus`). The document's
title is the page's title and the display name. A stored report's and a dashboard's details pages
draw the `report` and `dashboard` skeletons.

The launch redirect at `/` leads to the last tenant when the boot record names one for this user,
else to the user's one live tenant, else to the picker; each tenant it picks marks the entry
automatic. At launch it replaces `/`; a link to `/` inside the app pushes, so Back returns to the
page it left. Entering a tenant records it as the boot record's `lastTenantId`.

`TmUrls` builds every URL of the routed tenant (`forTenant` builds another's), parses a search or
list page's query, classifies a stored URL (`describe`) and loads a route's chunks at idle
(`preload`, running no guard). The search query codec prints its canonical form: defaults left out,
`q` stripped of bidi controls, and the free filter in the fragment as `#d=`, base64url JSON, which
no server log sees.

## Shortcuts and the shell frame

`TmShortcuts` is the one keyboard listener for app-level shortcuts: a bubble-phase `keydown`
listener on the document, so a focused grid, editor, menu or dialog handles its own keys first and
wins them by preventing the event. It ignores a prevented key, a composition, an auto-repeat, and
every key while the busy overlay runs or the session is not active. It matches with `tmKeysMatch`,
so `Mod+K` works while an Arabic layout types `ن`. In an editable field only `inFields` shortcuts
run (the default for keys with `Mod` or `Ctrl`), and on an Apple platform a key that Option turns
into another character is typing. While a modal is open only `overModals` shortcuts run, besides
the page shortcuts of the top dialog's own page context, which the page actions register through
the internal `ɵregisterPage`. A shortcut that runs is prevented, stopped and reported as the
sampled `tm.shortcut.used`.

```ts
inject(TmShortcuts).register({ id: 'acme.credit-review.approve-next', keys: 'Mod+Shift+M',
  labelKey: 'Acme_CreditReview_ApproveNext', scope: 'page', run: () => this.approveNext() });
```

The platform and pages draw keys from disjoint families. A `tm.` id registers only its keys in
`TM_RESERVED_SHORTCUTS`; every other id takes `Mod+<key>` or `Mod+Shift+<key>` (except `Mod+K`
and `Mod+/`), `F2`, `Alt+PageUp` or `Alt+PageDown`, and only `dashboard.exit-presentation` takes
`Escape`. The registry also refuses the keys a focused grid handles with a modifier (all but
`Mod+Enter`, which the grid prevents when it acts), `TM_BROWSER_KEYS`, and the keys of a live
shortcut, comparing `Mod` as both Ctrl and ⌘ so a conflict fails on every platform. Development
throws `TmShortcutConflictError`; production drops the registration and reports
`tm.shortcut.conflict` with the id and the reason. The registry's copy of the grid's modified keys
keeps the grid's binding table off the first frame; a unit test holds it equal to `TM_GRID_KEYS`.

The shell frame's rows are root CSS variables in `styles/tm-frame.css`: the app bar (40 px), the
banner row (0, or 32 px while a banner shows) and the pinned bar (32 px), summed as
`--tm-shell-top`, which pages, popovers and the toast host read. `TM_SHELL_LAYOUT` mirrors the
heights, and a tooling test holds the two equal. `TmShell.setImmersive(true, destroyRef)` takes
every row away through an attribute on the root element until the caller gives them back or its
`destroyRef` ends. `TmShellMain` says what the tenant shell's `main` shows: the route host, or a
component the error presenter puts in its place (the tenant-state page), until `restore()` or a
navigation to another path.

Both shells render `tm-shell-frame` from `@tellma/core/shell`: the skip link first, then a
`header` with the projected app bar (`[tmShellBar]`), the banner row and the projected pinned bar
(`[tmShellPinnedBar]`), then `main#tm-main`, the one region that scrolls, and an empty, hidden
`aside`. The frame writes the heights of the rows it shows on the root element while it lives (the
newest frame wins while two overlap in a navigation) and an immersive frame renders no `header`.
The tenantless shell (`/tenants` and `/signed-out`) puts an ink app bar with the wordmark, the
language menu (with two languages or more) and the account menu (My account while the
distribution's identity facts are stored, and Sign out) in it; the signed-out page shows the
wordmark alone. Its pages are a lazy chunk of `/shell`, so a tenant's first frame carries none of
them; `tellma-client build` prefetches that chunk, so a launch to either page fetches it beside
`/shell` rather than after it. Their menus and the avatar's image stay out of the first frame too.
An app's bundler puts the code a lazy chunk uses from a file into the first frame's chunks
whenever the first frame reaches that file through static imports. So the size gate's
static-graph check (`"tellma".staticGraphExcludes`) fails if any chain of static imports from
the primary reaches `@tellma/core-ui/menu`, `@tellma/core-ui/image`,
`@tellma/core-ui/l10n-input` (the parsers a lazily loaded grid or form uses) or
`@tellma/core-ui/kbd` (the key caps a lazily loaded menu or dialog draws), even one the primary
never uses; the same check keeps `@tellma/core-ui/kbd` off the eager `/shell` and `/attention`.
The primary takes `TM_BLOB_FETCHER` from `@tellma/core-ui/blob-fetcher`, and the shortcut
registry and the app bar take the keys grammar from `@tellma/core-ui/keys`, for this reason. The tenant picker renders the stored memberships in its first frame and reads them again with
`TmLaunchCache.revalidateUser()` only after that frame: live tenants by their name in the active
language, each sandbox indented under its live tenant, the badges and the reason a tenant cannot be
opened, a search from seven memberships kept in `?q=` (Enter follows the only enabled match, Mod+K
focuses it), the skeleton, the error state of a failed read with nothing stored, the empty state,
and the notice of a tenant the user can no longer open after an entry they chose.

The tenant shell (`:t`) puts a 40 px ink app bar in the frame and the routed page in `main`. The
bar renders from the launch documents, so a warm launch's first frame is complete with no request:
the wordmark (the mark below md) linking to the tenant's home; Menu and search, grouped from md,
with the search field from lg and its `Ctrl K` keycap from xl, which call the launcher; Back and
Forward in installed mode, from the Navigation API or, without it, the router's page ids, a chunk
of their own that loads only once the app runs installed into the box the bar reserves; each
distribution slot's button with its badge's count overlaid, which opens the slot's panel in a
popover from lg and in an end drawer below; fixed 30 px boxes for the bell and the tray and
zero-width ones for help and the assistant; the Sandbox, Read-only and Maintenance markers, each
with its popover; and the session button, with the user's initials on the tone of their record key
and their name and the tenant's as the width allows. While a cold launch's sync runs, the names come
from the profile cookie and the tenant's name is a skeleton; a failed sync shows the error views'
error state with Retry, and `TmShellMain` can put the tenant-state page in place of the route host.
The session menu (the tenant card, My settings, the language and calendar switches with two choices
or more, the theme, Keyboard shortcuts, About, Report a problem, the slots below md and Sign out), the popovers and
the drawers are a chunk the bar loads at idle or on the first hover, focus or press of their
buttons, and that chunk's avatar, which can show the user's photo, replaces the first frame's
initials. The About dialog (an About tab with the wordmark, the distribution's description, the
versions, Reload while the server is newer, the copyright and the legal links, and a Diagnostics tab
that loads the Diagnostics panel from `@tellma/core/support` on its first selection, or shows the
offline line with Copy diagnostics' shortcut when that cannot load) and the Shortcuts dialog (`Mod+/`: the
general, page, grid and launcher keys with a filter) are a chunk each, which open over a placeholder
in their final geometry. A tenant switch creates a new shell and clears the launcher's text. While
the launcher is open, a page that renders after a navigation leaves focus in it: the page's focus
move waits, and runs as the launcher closes, before the launcher gives focus back.

The pinned bar is the frame's 32 px row under the app bar while `TmPins.visible()` holds (the
default, so the row is open from a cold launch's first frame): the user's pins and folders as
chips, labels cut at 120 px, the routed page's pin full height in teal with `aria-current="page"`
and the folder that holds it in the same styling, then as many as fit with the rest in More, then
the pin control (`Alt+Shift+P`, Pin this page or Edit pin, disabled with a reason at 30 pins, on a
link past 512 characters and while the tenant is frozen) and Manage pins. The fit reads every
item's width from a hidden measuring row at the current chip's weight, after each render that
changed the items, the breakpoint, the language, the direction or the loaded faces, and a
`ResizeObserver` refits from those widths and renders in the same callback; each chip takes its
measured width as its box, so becoming current, a hover, focus and, from md up, navigation move
nothing. The chips stay hidden until the first fit, which waits for `document.fonts`. Below md the
chips are pills, the current one first. The chips are one tab stop that the arrow keys, Home and End
move by direction; Down opens a menu chip. A revoked or unavailable pin is a locked chip whose menu
says why and unpins it, and a folder's chip opens its pins. Pinning opens the Pinned popover on
the pin control when the new chip shows, else a toast says so once; the popover renames the pin,
files it in a folder or a new one, and removes it. Chips drag along the bar and into folders.
`TmPins` holds the edits (`pinCurrent`, `update`, `move`, `remove`, `addFolder`, `removeFolder`,
`replace`, `setVisible`), each written through `TmPreferences` and reported as
`tm.shell.pins-changed { op, via, count }` (`tm.shell.pinned-bar-toggled { visible }` for the
switch). The Manage pins dialog (a reorder list of the pins and folders, each folder with its own,
Rename, Move to, Remove, New folder, the bar's switch, which applies at once, and Save, which
replaces the pins) and the launcher's Pinned-band commands, Pin this page or Edit pin and Manage
pins…, come with the tenant shell.

```ts
const pins = inject(TmPins);
if (pins.canPinCurrent()) {
  const pin = pins.pinCurrent();
  pins.update(pin.id, { label: 'Month-end invoices' });
}
```

`tmSearchNormalize` (`@tellma/core/search-normalize`) folds a query and the terms it matches the
same way: bidi controls stripped, NFKD with Latin and Arabic marks removed, lowercased, the
interchangeable Arabic letters folded and tatweel dropped, Arabic-Indic digits as 0-9, and
punctuation and symbols as single spaces. Nothing on the first frame matches text, so it is an
entry point of its own rather than part of the primary. The size gate's static-graph check
(`"tellma".staticGraphExcludes`) proves that neither the primary nor the eager `/shell` and
`/attention` reach it through static imports, so the shell's deferred launcher panel and Shortcuts dialog load it with
`import()`.

## Banners and the input-idle clock

`TmBanners` holds the conditions the shell's 32 px banner row shows, one at a time: the head by
level (1 connection lost, 2 reserved for critical announcements, 3 update, 4 warning, 5 info), then
by the order `show` first ran, or the banner the user paged to, until it closes or is dismissed. A
banner of a higher level takes the row at once; one of a lower or equal level adds to the pager's
"1 of 3". `show` with a live id updates it, and the handle's `update` and `close` change or remove
it. Levels 1-3 are the platform's: a distribution's banner there throws in development, as does a
dismissible banner at level 1 or 2. A dismissal holds for the rest of the tab's life, and the update
banner's (shown through the internal `ɵshow` with the version as its scope) for that version only.

```ts
const ref = inject(TmBanners).show({ id: 'acme.period-closing', level: 4, tone: 'warning', dismissible: true,
  message: computed(() => t('Acme_Banner_PeriodClosing')) });
// When the condition ends:
ref.close();
```

The row never moves the page under the user's hands. `current` (what the row renders) and `visible`
(the row is open; the shell sets `--tm-banner-height` from it) change the row's height only at an
idle moment: `TmInputIdle`, the tab's one clock, turns `idle` 2 s after the last `keydown`,
`pointerdown`, `pointermove`, `wheel` or `touchstart` on the window, heard by passive capture
listeners, and `whenIdle()` waits for it; spec 0024's time-zone prompt waits on the same clock. A
message swap in an open row, the user's own dismiss and any change while the page is hidden apply at
once, and a row whose last banner closes while it waits stays open and empty until the gate. The
internal `ɵhead` follows every change at once, so the banner host announces a banner when it is
queued, before the row opens. Each banner's time from queued to shown is the timing
`tm.attention.banner { id, level }`.

`provideTellma` starts the platform's offline banner, `tm.offline`, in every shell: it shows once
`TmApi.online()` has been false for 5 s, and closes when it turns true. The update banner,
`tm.update`, is the update service's.

`@tellma/core/attention` holds `tm-banner-host`, which the shells place in the banner row. It renders
`tm-banner-bar` from `current`, wires its action, pager and dismiss buttons back, never takes focus,
and owns the one visually hidden live region: assertive for level 1, polite otherwise, written once
per banner that becomes the row's. A dismiss that empties the row while focus was in it moves focus
to the page's `main`, so it never falls to the document's body.

## Attention: the badges, the verbs and the arrivals

`TmAttention` reads the routed tenant's stored `inbox` and `assignments` and renders the bell's and
the tray's badges from them: the bell's count of unseen notifications (`99+` from 100), its
`attention` tone while a warning or an error is unseen and its count of jobs that are pending or
running, the tray's count of open assignments and its accent while some are new, each with its
accessible name. `toggle` opens a panel or closes it; opening shows the stored document at once,
quiets the badge, marks the document seen when it shows something new, then reads it once.

```ts
const attention = inject(TmAttention);
const unseen = computed(() => attention.bell().count);
attention.toggle('bell', 'click');
await attention.read([4102]);
```

The verbs (`read`, `readAll`, `clear`, `clearRead`, `stopJob`) apply in the same frame through the
tab's overlay, then call the server; an inbox verb's overlay drops when a copy arrives whose inbox
version is at or above the one the verb returned, so a copy read before the verb committed never
undoes it, whatever order the copies were saved in. A failed verb drops its overlay at once and
toasts sticky with "Try again". The verbs do nothing on a frozen tenant or offline (`writable`). The
server calls, and how the overlays change a copy, load as a chunk of their own with the first call,
which opening a panel makes; so the first frame carries only the overlays' bookkeeping, and a verb
made before that chunk ever loaded applies as the chunk lands.

`TmArrivals`, which the tenant shell creates, toasts what arrives in the visible, focused tab: a
notification of a toasting type (by severity, with Download or View), one assignment (with its
caption and the assigner's comment, and Open) or several grouped (View opens the tray), and a tenant
that turned read-only or frozen. A tab's baseline is the first copy written after it started, and
each later copy's arrivals are the rows newer than the previous copy's newest, so nothing that
arrived before pops up and a tab that gains focus replays nothing. The user's
`notifications.toasts` preference (`tmNotificationToastsKey`) turns the notification and assignment
toasts off. Inside a tenant the toasts' overflow pill reads "{n} more · Open notifications" and
opens the notifications. What arrived and how it toasts, with its strings (`tm.arrivals`), load as
a chunk with the first copy handed on.

`@tellma/core/attention-rows`' `TmAttentionText` renders server text in the reader's language, following every language switch
with no request: a notification's title and detail from its type's keys, a job's label (its own key,
then its handler's, then the handler's fallback, an `entity` argument naming an entity rendering as
its plural label), a job's message, and an assignment's caption (the title with its code split out
for an isolate, the detail, and the amount at its own scale with its currency's code). A
distribution that rewords that title overrides `tm.attentionRows.assignment.title`; the key was
`tm.attention.assignment.title` before the rows had an entry point of their own, and an override
under the old name changes nothing.
`TmOutcomeToasts` raises the outcomes the platform's own pages toast: "Started in the background."
with Track, and the sticky "Exporting…" with Cancel. Each method returns the toast's handle at once,
while the toasts load as a chunk of their own with the first outcome: an update made meanwhile
applies as the toast shows, a toast closed meanwhile never shows, and a chunk that cannot load is
reported to telemetry and closes the handle.

## Attention: the bell, the tray and their panels

The app bar places `tm-bell-button` and `tm-tray-button`, 30 px buttons with the badge's overlay
counter, its accessible name and `aria-keyshortcuts`, and, on the bell, a ring while a job runs. A
press, Alt+Shift+U or Alt+Shift+Q toggles the model's panel; pointer hover, focus and the first idle
moment load the panels' chunk ahead of the press, and the panels' chunk loads the server calls'
chunk in turn, so the first panel's verbs apply in their click's frame. The panel opens in a
popover from lg and in the end drawer below it, which gives focus back to its button however it
opened, renders from the stored document with the tab's overlays in the frame it opens, focuses its first row, and publishes an overlay page context, `panel:bell` or `panel:tray`,
with its `attention.*` actions. Each list is one tab stop with roving rows (the arrows, Home and End;
Delete clears a notification). An update that lands while a list shows leaves focus on the row that
holds it, wherever that row moves, and a click opens a row only when that row was pressed: one whose
press began on another row or outside the list, as when an update slides a row under a lifted finger,
opens nothing, while one that comes with no press, as some assistive technologies send it, is taken.

The bell's panel holds Mark all as read and More options (the settings and a confirmed Clear read),
the newest three running jobs with a row by status (a progress bar, Held, Awaiting confirmation
with Review, Stopping…) and Stop, which asks first in the job's kind's words with "Keep running"
to back out, and shows Stopping… without waiting for the server, then
the notification rows: each a link to its open route with its severity's icon, Download for a
finished export, its time and Clear. Rows that arrive while the list is scrolled down wait under a
pinned "{n} new" button; a status line with Refresh shows while live updates are paused. A frozen
tenant shows no verb; offline, each verb stays, disabled with "You're offline". Mark all as read and
Stop run through the page actions' dispatcher, as the page context's actions do; a stop naming no
job the bell shows running is refused before its question. A verb that removes
its own control keeps focus in the panel: Mark all as read moves it to More options, a stopped job's
row to its title, a row that leaves to the row in its place, and a list that empties to the heading,
so the popover stays open. The tray's panel lists the open assignments through `tm-assignment-list`,
marking those assigned since the tray was last opened "New", every one for a user who never opened
it; it applies each update at once, however far it is scrolled. The panels' chunk also registers the support dump's `attention` section: the open
panel, the badges and the shown banners.

The toast policy's durations are `TM_TOAST_FEEDBACK_MS` (4 s, an outcome the acting tab raises) and
`TM_TOAST_ARRIVAL_MS` (6 s, an arriving notification or assignment).

## Attention: the Notifications and Jobs pages

The core feature declares the attention pages on the search and details frameworks. Their labels
(the tabs, the page actions and their confirmations) are Core's shared resources, which reach the
client in the string packs, so the primary carries none of their text; every component they name
loads from `@tellma/core/attention-pages` with `import()`.

- **Notifications** (`/{t}/notifications`, search-only): the All and Unread tabs, newest first, a
  text cell with the severity's icon, the title and the detail, bold with a dot while unread, and
  Mark all as read, Clear read notifications (confirmed), and Mark as read and Clear on the
  selection. A row opens through the open route.
- **The open route** (`/{t}/notifications/{id}/open`) finds the row in the stored inbox, else reads
  it, marks it read without waiting for the write, and replaces its URL with the row's target: a
  held-jobs notice opens the user's own jobs, a failed or confirmation-waiting job's notice the
  record that owns the job, else the job, and a notice with no target the Notifications page. A row
  gone or hidden shows the not-found view in place.
- **Jobs** (`/{t}/jobs`, under Administration): the All jobs and My jobs tabs, the job's label, its
  status (a stopped job reads "Stopped", a confirmation-waiting one "Awaiting confirmation"), and a
  progress cell: the bar and percent while running, the error once failed or held, "Waiting to
  start" before it starts, and a Review link to the record that owns a confirmation-waiting job.
  Stop always confirms; Resume shows for a held job alone.
- **The job details page** (`/{t}/jobs/{id}`) opens with a progress block of fixed geometry (the
  status, the bar, the message and "Started {time}") and a link to the record that owns the job once
  it succeeded, failed or waits. A confirmation-waiting job lists its warnings to its initiator, then
  "and {n} more", with Confirm, which sends the warnings' distinct keys and reads the job again; a
  read-only or frozen tenant, or offline, disables it with the reason. While the job is pending or
  running the page follows it: `job.changed` naming it and a poll while the document is visible
  (every 5 s when the event cannot reach this viewer, else every 30 s) run quiet refreshes, at most
  one in flight and one queued, and a status change is announced politely. The rule is
  `/attention-rows`' own, which the import page follows its job by too.

The Assignments page (`tmAssignments`) is a member of the core feature, declared in a module of
its own: its three tabs (Assigned to me, Assigned by me, All), its target cell, whose body is a
chunk of `/attention-pages`, and a row link that opens the row's target. The stack's `summary` and
`seen` actions serve the tray and the home lists, so the declaration lists them to leave them out
of every page. The list cells
ship in the entry point itself; the open route's and the job details page's bodies are chunks of
their own, each behind a thin shell that draws a skeleton and, if the chunk does not load, the
inline client-outdated or offline view.

## Attention: the Notifications section of My settings

`@tellma/core/attention-pages` holds the hub's Notifications section. `tm-notification-settings`
and `tm-notification-settings-page` are thin shells: the section's body (its model, its saving,
its template, its styles and the `tm.attentionPages` strings) is a lazy chunk of the entry point,
budgeted on its own line, which the shell loads when it renders, drawing the body's first-read
skeleton meanwhile. The entry point's other pages and list cells therefore never download it. A
chunk that fails to load follows the route host's rule: it is reported to telemetry, the worker
checks for an update, and the section shows `client-outdated` (Reload) or `offline` (Try again,
which follows the route host's rule) inline, in the primary's `tm.errors` strings, with `aria-busy` cleared
and the page context in error. The same inline view shows when the error views' entry point does
not load after a failed read, its Try again reading again.
The body reads the user's stored deviations (`notification-preferences/get`) and lays the client metadata's
notification types out as one card per category, in the order of each category's first type: one
row per type, one column per channel in registration order, the labels being the server's
`NotificationCategory_*`, `NotificationType_*` and `NotificationChannel_*` text. A cell is a switch
named "{type}, {channel}" showing the stored value, else the channel's default; a type the user
cannot mute shows its inbox switch on, disabled and described "Always on", and a channel-only type
shows "—" in the inbox column. Below md each type's switches stack under its label.

Every change applies in its frame. 600 ms after the last one the section sends the whole set,
omitting the cells at their defaults, with one save in flight and the latest state after it; the
header reads "Saving…", "All changes saved", or "Couldn't save your changes" with Try again, and a
`422` reloads the set and shows the 400 dialog. Leaving the section, or turning it to another user,
sends a change still waiting out its 600 ms at once; the page hiding (a closed tab, a reload, an
external link) sends it as a keepalive `TmApi.send`, as `TmPreferences` and the locale writes do.
Stored rows for types or channels this bundle does not know are kept and sent back unchanged with
every save, since the save takes the caller's complete set. Only the first read shows the skeleton: a
reload over the shown values (after a `422`) keeps the cards and their focus in place, with the
switches read-only until it ends; it leaves another user's pop-up switch alone while that switch's
own save waits, runs or has failed. The pop-up card's switch is `notifications.toasts`
through `TmPreferences`, applied at once. While `TmAttention.writable()` is false every control is
disabled, with "You're offline" or the frozen tenant's reason as its tooltip and description, and
the values stay; a read-only tenant saves the switches but disables "Send a test" with its reason.
The test card has one row per channel beyond the inbox, with the address the channel would use (the
contact email, else the email, for `email`; no SMS channel is registered yet, so no other channel
resolves one) and "Send a test" (`users/me/test-notification`), whose
result shows beside it and is announced politely. A missing address, and an email address the
provider refused, link to the profile that corrects them; a refusal on another channel names the
channel.

Given `[user]="id"`, the section reads and saves that user's set through
`users/notification-preferences/get` and `save` and their pop-up value through
`users/preferences/get` and `set`, at once (turning pop-ups back on, the key's fallback, deletes the
stored value through `users/preferences/delete`, as the signed-in user's preferences do), and has no
test card; `[headingLevel]` sets its cards'
heading level for a dialog. `tm-notification-settings-page` holds the signed-in user's section and
publishes its page context: kind `settings`, route `/:t/me/notifications`, state
`{ category: 'notifications', mode: 'edit', dirty }`, and the `notifications.settings.set`
(`{ type, channel, enabled }`, saved like a click) and `notifications.settings.test` (`{ channel }`)
actions. It has no form: a form's proposal never saves, and every change here does.

## Page context and page actions

Every routed page and context-bearing dialog publishes one `TmPageContext`: its kind, route
template, title, data status, kind-specific state, visible rows, form, errors and actions, each a
signal read only when a reader asks. `TmPageContexts` holds them: `current` is the newest routed
context, `overlays` the dialogs' (`overlay: true`) in registration order, and `top` the topmost
dialog's, else `current`. `provideTmPageScope()` gives a page or a dialog its own scope, with its
own `TmPageContexts` and `TmPageActions` bound to it: inside it, a second routed context replaces
the first and keeps the first one's actions after its own, and everything registered in it ends
with it or with its `DestroyRef`.

```ts
inject(TmPageActions).register({
  id: 'acme.credit-review.suggest-limits', labelKey: 'Acme_CreditReview_SuggestLimits', icon: 'wand',
  group: 'primary', shortcut: 'Mod+Shift+A',
  invoke: async () => { await this.suggestLimits(); return { outcome: 'done' }; },
});
```

`TmPageActions.register` adds an action to its scope's context, even before that context registers;
outside any scope, to `current`. A context's published `actions()` are its own, those of the
contexts it replaced, then its scope's, ordered by group (toolbar first), `order` (default 100) and
registration. While a context is `top`, its actions' shortcuts are live in `TmShortcuts` (scope
`page`); a dialog's run while that dialog is the top modal. Every origin invokes through
`TmPageActions.invoke(id, args, origin)`: it finds the action in `top`, the lower dialogs, then
`current`; refuses a disabled one with its `disabledReason` as the message, announced politely to a
user or a shortcut; refuses one already running or asking; asks `TmConfirm` (loaded on the first
question) with the danger choice for a destructive one, whoever invokes it, and checks it again
once answered; then runs it while `running` holds its id. A throw becomes `failed`, and one that is
not a `TmApiError` is reported to telemetry. Each found action's invocation emits the sampled
`tm.action.invoked`. Development throws for a malformed id, a destructive action without
`confirm`, and a shortcut on an action whose `params` require members.

An action registered with `placeholder: true` only holds the place of one that registers later
under its id in the same context, such as an action of a layout whose code is still loading: the
context publishes it until that action arrives, which then takes its place, so the views do not
move. A details declaration's `createActions` asks the details host for such placeholders: each
shows with Save and Cancel in create mode, disabled, until the create layout registers its own,
as the stored reports' declaration does for the studio's Preview.

`tmSerializePageContext(context, { includeData })`, in `@tellma/core/page-snapshot`, reads a
context once into plain JSON for the support dump and a future assistant. Nothing on the first
frame reads it, so its callers load it with `import()`. Without page data it leaves out the rows, the form's values
and the errors' messages, masks every string of the search query's `q`, `filter`, `columnFilters`
and `custom` and of `parameters` as `"…"`, and titles a details page by its entity's singular
label, which alone needs an injection context or an `injector`. `TM_HELP_ARTICLES` is the help drawer's
seam, declared and never provided here. `@tellma/core-testing`'s `TmPageContextHarness` reads the
registry and invokes actions in tests.

## The stock pages

The platform's implicit `core` feature declares the stock pages, as data in the primary,
under the launcher's Administration section: Users (10), Roles (20), the access page (25),
Settings (40), Schedules (50), Exports (70), Imports (80), Outgoing emails (90) and Support
requests (100); a pack's pages fall between them, as the GL pack's Centers (30) does. Each entity declaration sets its search
page's columns and order and its promoted actions, with the facts each action's `visible`
predicate reads: Invite shows on an active person who has not joined, Issue credentials on an
active service account, Preferences on a person, Retry on an email still on its way or failed and
Cancel on a pending one; a schedule outside the built-in band (ids up to 999) offers Deactivate,
and Take over when it runs as someone else. A distribution patches any of them through
`overrides` and drops one through `hide`, as with any declaration:

```ts
overrides: [tmEntity('core.User', { columns: ['Name', 'Email', 'IsActive'] })],
hide: ['entry:core.OutgoingEmail'],
```

`tmJsonTextSchema(member)` is the rule a declaration's `validate` takes for a member that holds
JSON text, as the schedules' arguments do: its check, with Signal Forms, loads with the record's
form, never with the first frame, and refuses text `JSON.parse` refuses, in the active language.

Support requests (`tmSupportRequests`) lists the requests the user may read, newest first by the
stack's own order: every member reads the ones they sent, and an administrator every one. Its
entry shows only while the distribution accepts support requests (`visibleWhen`), the stack has no
save, so neither page offers Create or Edit, and `submit`, the support dialog's own call, is listed
so the pages leave it out on purpose. Its details layout, `TmSupportRequestDetails`, is
`@tellma/core/support`'s: the request's fields (the number, when and by whom it was sent, the page
as an in-app link, both builds with a "Differs" badge when they disagree, whether it holds page
data, and when it expires), the message with its trace ids and the downloads of the diagnostic
file and the screenshot, then `tm-support-dump-summary` (`TmSupportDumpSummary`), which reads the
stored diagnostic file member by member: the screenshot's thumbnail in a fixed 16:9 box, which
opens the full image, the captured errors, the slow requests, the browser and the locale. The
layout's body is a deferred chunk of its own, so the support dialog and the Diagnostics panel never
load the details framework.

Everything the other pages render loads lazily, from `@tellma/core/admin`: an action without a
dialog of its own opens the generated dialog its metadata describes, and the access page shows the
shell's placeholder while its body loads. The stock actions' icons load once the app has started,
since no first frame draws them.

`tm-json-field` (`TmJsonField`) is the field a layout gives a member that holds JSON text, such as
the schedules' arguments or an export's request: indented, left to right and cut to six lines until
Show all in view mode, mono text in edit mode, whose check is the declaration's
`tmJsonTextSchema`.

```html
<tm-json-field path="ArgumentsJson" [span]="2" />
```

### The user page

`tm-user-details` is the users' layout: one card of the user's fields with the tabs below them,
then the audit card. Its parts have no card of their own, so a distribution's layout reuses them
beside its own fields:

| Part | Shows |
|---|---|
| `tm-user-fields` | Image, Name and Kind; for a person, the sign-in email (locked once the invitation is sent, with its hint), the contact details, Gender, `tm-user-locale-fields` and `tm-signature-field`; and the title row's `tm-user-state-badge` ("Not invited", "Invited" or "Joined") |
| `tm-user-tabs` | Roles (`tm-user-memberships`), Sign-in (`tm-user-sign-in`) and, for a reader of roles, Access (`tm-user-access`) |
| `tm-user-memberships` | the memberships as an editable grid of Role (active roles that are not public), Period and Notes, between 4 and 12 rows tall, and the hint about public roles |
| `tm-user-sign-in` | how the user signs in: not invited yet, invited (the status, the last error, Check delivery) or joined; a service account's client id with Copy, or none yet; and when the user was last active |
| `tm-signature-field` | the signature on a light paper box (`--surface-paper`, light in both themes) in view mode, the image editor in edit mode |

The Period column reads the window in the display zone: "Permanent", "Scheduled · 20 Nov 2026,
14:00–15:00 (GMT+3)", "Active until 15:00", "Active since …" or "Expired", and re-renders at the
next boundary among the rows. Its popup pane edits the window: Permanent or Time-limited, then
Starts (Now, or a date and time) and Ends (1 hour to 1 week after the start, or Custom). The pane
writes both bounds as one grid transaction, one undo step; on the placeholder row the new row
takes both.

```html
<tm-details-card><tm-user-fields /><tm-field path="Department" /><tm-user-tabs tmDetailsCardSection /></tm-details-card>
```

Invite's dialog asks "Invite {name}?" or "Invite {n} users?", says what happens (no email on a
sandbox tenant) and that a sensitive action asks the user to confirm it is them. One person invited
closes it; otherwise it lists each user's result, and a 502 partial failure adds "Try again for
these" for the users the server never attempted. Issue credentials' dialog warns that a rotation
stops the current secret, then shows the client id and the secret once, each with Copy, and asks
before closing when nothing was copied. The secret stays in the dialog: the outcome it reports, to
the page and to an assistant, carries no result, and the secret reaches no page context, draft or
telemetry.

Preferences, for a person, opens "Preferences for {name}": a Display card with "Show the pinned
bar", read with `users/preferences/get` and written at once with `users/preferences/set` (or
`delete`, for the default), and the Notifications section of My settings for the user, with no
test delivery. Every change saves itself; a failed write says "Couldn't save your changes" with Try
again, and the footer holds Close only. Its reads and writes go to the tenant it opened in, so a
write that lands after Close and a tenant switch still reaches its user. The section loads with
`import()` from `@tellma/core/attention-pages`, with client-outdated or offline inline when it
cannot.

### The Access tab and the access page

`tm-user-access [user]` answers "what can this user do, and why": one row per resource and action
the deployment registers (the wildcard aside), grouped by resource, each named as
`TmPermissions.label` names it beside its raw pair, and Allowed, Allowed for some records or Not
allowed. It checks the pairs with `access/check` in chunks of 200, two in flight, rows showing as
chunks land. Leaving the page aborts the checks in flight. On the user page, whose tabs stay
rendered once visited, selecting another tab aborts them too and keeps the rows that landed, and
selecting Access again checks the pairs still without a decision. A row expands to its reasons: the
roles behind it (links, "until {time}", filters in mono), a criterion's reason, the system user, the
permissions not in effect, and "Who else has this", a link to the access page on the pair. A search
matches labels and raw names, a filter shows All, Allowed or Not allowed, and Refresh checks again.
A language switch renders the rows again with no request. Its body is a chunk of its own; a chunk
that does not load shows client-outdated (Reload) or offline (Try again, which reloads the page,
or, while the browser is offline, keeps the view and says the app is offline) in its place, as do
the access page's body and its user picker.

`TmAccessPage`, the `access` page at `/{t}/access`, has two tabs whose state the URL holds:
By permission (`?resource=acme.JournalEntry&action=Post`) picks a pair from a searchable picker and
lists its holders from `access/holders`: an Everyone banner when the public roles or the criteria
grant every user, a grid of the holders the reader may see (avatar and name, linking to By user;
the access with its end; the roles; the filters), "Showing the first {n}." for a capped answer or
"{n} more you can't see.", and a Not in effect disclosure. By user (`?tab=user&user=9`) picks a user
above `tm-user-access`, with a link to the user's page. A tab click or a pick replaces the URL, and
the page publishes an `access` context with `state: { tab, resource, action, user }`.

### The role page

`tm-role-details` is the roles' layout: on the Administrator role (id 1) a notice that it always
grants everything, then one card of the role's fields with the tabs below them, then the audit
card. Its parts have no card of their own, so a distribution's layout reuses them:

| Part | Shows |
|---|---|
| `tm-role-fields` | Name, Code and IsPublic, with its hint; the Administrator role's IsPublic is read-only |
| `tm-role-tabs` | Permissions, which holds the collection's count and errors, and Members, read again after a language switch, since the server orders and cuts them by name; a reader who may read some users alone sees the members among those, and a line that says so, never whether there are others |

The Permissions tab is an editable grid, between 4 and 12 rows tall, loaded in a chunk of its own
as the tab first renders (the tab's place registers at once, so a failed save's summary can open
it). Its columns:

| Column | Shows |
|---|---|
| (status) | a marker whose text says what is wrong with the row (its first error) or why its stored grant does nothing (the read's `problems` extra) |
| Resource | the securables by feature, "All resources" first; a public role cannot pick it. A change to a resource that lacks the row's action, picked, pasted, filled down or deleted, clears the action in the same undo step (the grid's `dependentEdits`). A picker closed without a pick on the placeholder row adds no row |
| Action | the resource's actions in the registry's order, then "All actions"; a pair that needs identity confirmation shows a shield |
| Filter | the filter, mono and left to right; its pane holds `tm-expression-editor`, which checks the filter as a role's save would as the user types, under a hint that names the records it covers. A pair that takes no filter reads "All records", read-only; F2 opens a read-only cell's pane read-only. A filter written in an older version of the expression language shows a Review and confirm button to a user who may edit the role, in view mode too: the pane then says so under the text, and Confirm sends the text, pair and public switch the user read, which the server compares with what it stores and validates before it alone moves the version. While an unsaved edit shows another pair or public switch, Confirm is disabled and the pane says what to put back. Unsaved edits stay |
| Notes | the notes |

A row whose pair names no wildcard links to the access page's holders of the pair: an icon link at
the row's end, whose accessible name and tooltip name the pair ("Who has Customers: Read"), so the
row-end column keeps its width in every language. A banner over the grid counts the stored
permissions that grant nothing; a row leaves it once its resource, action or filter changes, and an
"All resources" row once the role stops being public. Telemetry counts each read's problems once,
in view mode. The Administrator role's stored grant of everything is read-only, and the grid's
delete commands keep it: the context menu counts only the rows that go, and the grid announces the
rows it kept. A summary item on a filter's error
opens the Filter cell's pane.

The Members tab, also a chunk of its own, lists the read's `members` extra: the memberships that
have not ended, of users the reader may see, by name, at most 500 (a line says when the list may be
cut there). Each shows the avatar and name, linked to the user's page, Email, the invitation
state, Active, the Period in the user page's words and Notes; a search box filters a list of more
than 20 by name or email, in a frame whose height the read sets. A public role lists no one, and a read without the extra (a reader who
may not read users) says so.

```html
<tm-details-card><tm-role-fields /><tm-field path="Department" /><tm-role-tabs tmDetailsCardSection /></tm-details-card>
```

### The settings page

The settings route, `/{t}/settings` and `/{t}/settings/{category}`, loads `TmSettingsPage`: one
details page over `tmSettingsSource` beside My settings' nav, a link per settings category the user
may read, in the order the Core chunk states; below `md` a menu holds the links. The page shows
one category's cards, titled by its name. The bare route shows the first without naming it; a
link opens its category's URL on the same host, so one edit mode and one working copy span every
category, Back returns to the one before, and Edit stays on the one shown. A category whose
fields hold an error shows a dot on its link, and a failed save's summary leads to the field
wherever it is. A category the user may not read, or that does not exist, shows a message and a
link to the first one. In edit mode the keys of a category the user may not
save stay read-only, each with its lock; the tenant's typed members (its name, languages,
calendars, zone and formats) follow the General category's Save.

The working copy is the typed row with every readable value under `entries`, by key, and each
stored row's stamp under `entryStamps`. Save sends only what changed: typed members, with the typed
row's stamp, and entries as `entries.<key>`, each with its own stamp, so two administrators editing
different keys never conflict. A value equal to its key's default is sent as `null`, which removes
the stored row. Only a save that touches General needs a recent sign-in. The save's client view is
adopted at once under the tag its answer names, so its own response header syncs nothing; another
tab's or browser's save moves the stored settings, which a page in view mode reads again, even when
it moved while the page's read was out; an edit keeps its working copy, and reads the moved
settings once it returns to view mode. An edit's draft keeps only the typed members and the entries
it changed, each with the stamp it was read with, and never a secret; a resume lays them over the
fresh read, so a colleague's save of another member or key meanwhile is neither a conflict nor
reverted, and the notice says when the server changed one of the draft's own.

`tm-setting-field` shows one key: its label (the key's string, else its name's last segment as
words), its value, a Default chip while the key has no stored row, in both modes, and Reset to
default in edit mode. A Boolean edits with a switch, a string on one line, an enum with its options
or a checked list, a reference or another scalar with the value editor over the key's type, and
JSON or any other list in a monospace text area of one value per line, each line read as the server
reads the key's type, whose unreadable text is kept as typed and refused at Save. A secret shows Set or Not set;
Replace reveals an empty password input, Clear removes it, and Keep current undoes either. A secret
never reaches a page context or a draft.

General shows the organization's name, the content languages (a change from a filled position, or
a removal, asks first), the calendars, the time zone and the formats, then its keys. Any other
category renders its keys generically, one card per group. A feature's `settingsTabs` declaration
replaces a tab's body with its own component, which reads the page through `injectTmSettings()`;
`hide: ['settingsTab:invoicing']` in a later feature brings the generic body back:

```ts
tmFeature({ key: 'acme', settingsTabs: [{ category: 'invoicing', component: () => import('./invoicing-tab') }] });
```

The page's menu offers Refresh caches to whoever may save General on a tenant that admits writes:
it confirms, then makes every user's next request reload the cached settings, permissions and
lists.

The page loads the entities' metadata it renders over itself, showing the route's skeleton
meanwhile. Its layout and the General tab load beside the first read, a key's own edit controls
with the field editor once the record may be edited, and the patch with the client checks at the
first Save, each in a chunk of its own. Save holds the page under its busy overlay while that chunk
loads, so the copy it checks is the one it sends, and a chunk that cannot load says the page is
offline.

### The locale fields

The five locale fields offer only valid codes, under their value sets' labels, so an option reads
as the field's view does:

| Field | Offers | Scope |
|---|---|---|
| `tm-language-field` | the languages, each named in itself (`core.Language`) | `tenant` (the tenant's content languages, the default) or `offered` (every language the distribution offers) |
| `tm-calendar-field` | the calendars (`core.Calendar`) | `tenant` (the default) or `registered` |
| `tm-time-zone-field` | `core.TimeZone`'s current zones, never its aliases, grouped by their first segment, each with its offset now; a zone the browser does not know shows without one | — |
| `tm-region-field` | the regions (`core.Region`), sorted by their names, each with a sample of its numbers and dates | `language` (the active language's, the default) or `offered` |
| `tm-digits-field` | Latin and the native numbering system, each with `123` written in it; nothing renders when no language in scope has native digits | `language` (the default) or `offered` (the first offered language that has native digits) |

In a details layout a field takes its member's `path`, and a nullable member's first option is
"Tenant default (…)", naming the value the tenant gives. With no details page above it, a field
stands alone and binds `value`, with an optional `label`, `nullable` and `defaultLabel` (the default
option's own text, such as a settings page's "Language default"), `disabled`, and `error`, the
message a standalone field shows when the server refused its value. The server stays the authority:
a value outside its set comes back as the field's error. A stored value outside the options stays
as an option of its own, so it is never lost. Each option is a `dir="auto"` run, so a code or zone
id, which reads left to right, keeps its direction in right-to-left text.

```html
<tm-language-field path="PreferredLanguage" scope="offered" />
<tm-time-zone-field [(value)]="zone" />
```

### The Schedules and Outgoing emails pages

Their search pages show a schedule's job as its handler's label (the server's label, else its
English fallback, else the key) and the emails that need attention through a filter.

- **A schedule's page** shows, in its title row, a "Built-in" badge on a built-in schedule (an id up
  to 999), whose fields lock but its names, cron expression and time zone, and whose Take over and
  Deactivate hide; its Delete is disabled with the server's reason from the `permissions` extra.
  A paused schedule leads with why and what brings it back ("Paused because its owner, Huda, is
  inactive. Take it over, then activate it."). The job is write-once: a new schedule offers the
  handlers the app schedules, or says that none can be; a stored one shows the label beside the
  key. The cron expression is mono and left to right, with its hint; the time zone is nullable,
  "Tenant default (…)" standing for the tenant's; the arguments are a `tm-json-field`. The aside
  shows the `state` extra: the next run with how long until it, or "Not scheduled", the last run,
  occurrence and skip, and the last job, opening its page. Run now toasts the job it starts and
  reads the schedule again.
- **An outgoing email's page** badges its state and its delivery status in the title row, then
  shows four cards: the message (with the record it is about, labelled and linked to its page
  while the user may read it), its delivery (with the error's code in the reader's language), the
  body and the attachments. The body shows in `tm-email-body`, a sandboxed frame (no scripts, no
  same origin, no referrer) over a UTF-8 object URL of the HTML as stored, with a policy that lets
  it load only `data:` images and fonts and inline styles, DNS prefetching off, and a base that
  opens every link in a new tab. The tags go after the doctype the HTML opens with, past the byte
  order mark, white space, comments and bogus comments (such as an XML declaration) the parser
  lets precede it, so the email keeps its rendering mode, and first otherwise; the HTML is scanned
  the way the tokenizer reads those tokens, never parsed. Its `cid:` images resolve from the
  attachments that carry their Content-IDs, as `data:` URLs, images of up to 2 MiB only; the view
  shows busy while they load, for 5 seconds at most, then shows the email with those still to come
  unresolved. No remote content loads in it, which the viewer says. A link the email aims at its
  own frame does nothing: the app's Content-Security-Policy refuses the navigation, so nothing
  remote is requested, and the frame's load tells the viewer it left the document, which it then
  shows again, replacing the frame's history entry, so Back still leaves the page. Switching to
  Text and back shows the same document again. An HTML / Text
  control switches to the plain text, wrapped in its own direction; a plain-text email shows its
  text alone. The frame is 480 px tall, 320 px below sm; until the email lands, a placeholder holds
  the control's row and the frame's height, and the view is reported once it does
  (`tm.admin.email.body`). An explicit `<link rel="dns-prefetch">` or `preconnect` is outside any
  policy's reach in some engines.

### The Exports and Imports pages

Both stacks have no save, so neither page offers Create or Edit, and each row expires (an export a
week after it ran). Their search pages show the Resource column as the entity's plural label
(`TmEntityNameCell`, "Centers" for `gl.Center`, the name as stored for an entity the app does not
know), and say, while they have no rows at all, where rows come from ("Exports you run in the
background appear here for 7 days.", "Imports you start from a list appear here.") through the
declaration's `emptyKey`, which names server resources (`Core_Export_Empty`, `Core_Import_Empty`), so no bundle carries the copy. The exports' File column downloads the file, as every file column does;
the imports' list carries each import's job's status.

- **An export's page** leads with Download, then the resource, linked to its search page, the kind,
  the file, the row count, the expiry ("in 6 days" beside the date), the job and who ran it; the
  request the server stored sits in a collapsed card, indented, left to right and cut to six lines
  until Show all.
- **An import's page** shows its fields and a Result card over `tm-import-result-view`: the bar and
  "Importing… 40%" while its job runs (the live region says "Importing…" alone, so a moving percent is never announced), then the counts, the warnings or the errors. While the job is
  pending or running the page follows it by the job details page's rule, with quiet re-reads only,
  and announces each status change politely ("Import finished.", "Import failed: 3 errors",
  "Import stopped.", "Import waiting for confirmation."). A stopped import warns that the rows its
  result lists stay saved; a job that ended with no result (stopped before its claim, or failed with
  none recorded) shows why in the result's place, with View job. An import paused on warnings says so;
  its initiator reads the warnings at their sheets and rows, then "and {n} more", with Confirm, which
  sends their distinct keys (disabled on a read-only or frozen tenant, or offline; a list that moved
  on is read again, with the server's message), and Stop, which asks first and stops the job; anyone
  else, an administrator included, reads whom the import waits for. Deleting an import whose job may
  still run is refused by the server, and the page shows the refusal as any failed delete.

### My settings

`TmMeHub` renders the `me` route and its four sections: Profile (the bare route's section too),
Language & region, Display and Notifications. From md up a nav column lists them, the current one
marked `aria-current="page"`, with Account last, a link into the identity server's account page in
a new tab; below md a full-width menu button above the section offers the same links. The frame is
the global `styles/tm-me.css`, which the route host's `me` skeleton draws too. Each section
sets the document's title ("Language & region · My settings"), and its heading takes focus as it
opens. A member of several tenants reads, under the heading, that the section applies in this tenant
only (never on Display, whose theme is the device's). A read-only tenant locks Profile alone; a
frozen one locks every control that writes to it, under a notice, and leaves the theme and the
automatic time zone, which are the device's, live.

- **Profile** is a settings-kind details page over `tmMeSource`, which reads the stored `me`
  document's user with no request, saves the eight profile members through `users/me/save` with no
  step-up, and adopts the `MeResult` it answers. A move of the `me` document that leaves those
  members alone, such as a locale write's new stamp, rebases an edit, so its Save meets no conflict;
  a draft resumed after a reload follows the same rule, taking the fresh stamp unless one of the
  eight changed. Its draft key is its own (`core.User/me`), apart from the user page's.
- **Language & region** is a card of standalone locale fields, saved as each one changes through
  `TmLocalization.setLocale`, which coalesces the changes made within 600 ms into one
  `users/me/locale` write; "Tenant default" sends the member in `reset`. A status line under the
  card reads the routed tenant's save state, and after a refusal offers Try again, which sends the
  refused members once more; a 422 marks its field with the server's message. Another tenant's
  refusal shows nothing there. `tm-auto-time-zone` is the device's
  own "Change my time zone automatically" checkbox over `TmDeviceZone`, applied at once.
- **Display** holds the theme, a segmented control over `TmTheme`, and the pinned bar's switch,
  whose curated preference is written at once.
- **Notifications** frames `@tellma/core/attention-pages`' settings page, which the hub loads with
  `import()`.

## Navigation and pins

`TmNavigation` (in the primary) derives the launcher's entries for the routed tenant from the merged
declarations, after `hide`: every stack with a `query` operation and a segment (its plural label,
`file-text`, and a create page when the user may save one that has a details page), every page
without a path parameter (`square-dashed`, behind its securable), every coded report
(`chart-column`, behind its securable) and every feature entry (`link`, behind any one of its
`requires`). An entry with `visibleWhen` shows only while the distribution document is present and
the predicate returns true; a predicate that throws hides its entry and is reported once as
`tm.nav.visible-when`. `sections()` lists the sections with a visible entry, each ordered by `order`
(100 by default), then by the label in the active language; `items()` adds the search-only entries,
which name no shown section. The core feature contributes Analysis (800) and Administration (900),
Settings under Administration (shown with `Read` on any settings category the Core chunk lists, so
to no one when it lists none, unless a distribution gives it `requires`) and the search-only My
settings entries, whose labels are platform strings and whose synonyms are the launcher's own
`tm.launcher` strings, which load with the launcher.

```ts
const navigation = inject(TmNavigation);
navigation.byHref('/17/centers')?.label; // 'Centers'
navigation.resolve('/17/customers?f.CustomerType=in:Corporate'); // 'ok', 'no-access' or 'unavailable'
```

`resolve` judges a stored URL by the route table: `unavailable` when no route matches or
`visibleWhen` hides the declaration that owns its route, `no-access` when the route's permission
check fails, `ok` otherwise; a stored report's or dashboard's page reports a refusal itself.

The pins model's types and keys live here too: `tmPinsKey` (`nav.pinned`, curated, per tenant)
holds `{ v: 1, items }` of pins and one-level folders, and a value of another shape reads as no
pins; `tmPinnedBarVisibleKey` (`nav.pinnedBarVisible`) is the bar's switch, which My settings
writes. The rules the pinned bar applies to the items (8-character ids, URLs of at most 512
characters, titles of at most 80, labels and folder names of 1 to 40, 30 pins and 10 folders per
tenant, one level; what a pin captures of the routed URL; the current pin and a chip's label) live
with the bar and `TmPins` in `/shell`, as do the terms the launcher's search matches an entry by.
`TM_LAUNCHER_PROVIDERS` is the multi token through which a feature adds a bucket of results below
the launcher's pages.

The registry adds no icon glyphs to the first frame: the default and core entry icons are names,
which the launcher's own chunks register with their glyphs.

## Entities, display names and permissions

`TmEntities` answers route matching, URLs and the shells from the Core chunk's entity summaries and
the merged declarations: `summary`, `bySegment`, `declaration` and `label`. `load()` fetches the
Entities chunk once, with the entity model, a lazy chunk of its own (`tm-entity-model`) that
weighs nothing on the first frame. After it, `get` returns an entity's descriptor gated by the
routed tenant's languages: a twin beyond them is no property, and with two or three languages each
twin's label carries its language's symbol ("Name (ع)") and its `contentDir` its direction. An
action's argument fields are gated and labelled the same way, so the generated dialog never shows a
twin the tenant has no language for.
`enum` labels a named enum's values, and `resolve` reads a column key or path: a scalar or twin
(`value`), a multilingual group by its own name, `Name` (`text`), a navigation, or a blob navigation (`image`, `file`), with a
slash label and the foreign key's path. Before the load a development app throws; a production
app gets a descriptor of the summary alone.

```ts
await entities.load();
const name2 = entities.get('acme.Customer').property('Name2'); // label "Name (ع)", contentDir "rtl"
const editor = entities.resolve('core.RoleMembership', 'Role.ModifiedBy'); // a navigation end, fkPath "Role.ModifiedById"
```

`TmDisplayNames` renders any row's display name by the rule the server declares, in the active
content slot: integers ungrouped, dates in the calendar's numeric style, the fixed " - " between a
prefix and a name, "#7" when the row has neither, and no bidi control in the text.
`tm-display-name` renders the parts, each in a `<bdi>`. By id, `label` answers from a cacheable
entity's list, else from the rows the tab has read (`remember`, `rememberRelated`: at most 5,000
per entity, least recently used first), and `resolve` fetches the unknown ids of a frame in one
background query per 100, which a tenant change aborts. The held rows are dropped when the user,
the tenant or the tenant's content languages change, and kept through any other move.

`TmPermissions` answers from the access summary: `can` and `filtered` per securable, `allows` per
entity operation (the details page and the tenant's `ReadOnly` or `Frozen` state included), the
`disabledReason` a refused action shows, `label` in the Access tab's words, `sensitive`, and
`reachable`, the traversal rule a query's paths obey.

### Select plans, formats and typed values

`@tellma/core/entity` holds what the page families build on the registry. `tmSelectPlan(root,
keys)` reads each column key against the root entity and returns one column per key the user may
read: its kind (a value, a multilingual group, a navigation, an image or a file), its label and
type, its filter kind and the query's ordering for it (`orderBy('asc')`). A column declared
`{ path, display, queryable: false }`, whose cell shows something other than its value, takes
neither: no filter kind and no ordering, so no grid sorts or filters by it. The plan's `select`
holds every term the columns read, the root key first, each once: a group reads each of its slots, a navigation its
key and its target's display-name members, an image its `Variants` and a file its `FileName`.
Every term is checked against `TmPermissions.reachable`, and a key that names nothing, or that
reaches a term the user may not read, is dropped and reported with the reason. `rows(response)`
reads a query's rows into `TmPlanRow`s, keyed by column key and by term; an expression column
takes its type from the response.

```ts
const plan = tmSelectPlan(entities.get('gl.Center'), ['Code', 'Name', 'Parent']);
// plan.select === 'Id,Code,Name1,Name2,Parent.Id,Parent.Code' in a two-language tenant
const rows = plan.rows(result); // result: the query's row set
```

`TmFormats` writes a value as text by its type facts: decimals and longs exactly from their
decimal text, in the locale's digits and with no bidi control; dates in the calendar; an instant
in the display zone, labelled with its offset when the device's zone differs; enums and related
rows by their labels; an id, a foreign key's or an entity's own key, is written ungrouped. A
grid's cell leaves the zone label to the column header (`zoneSuffix`). `tm-value` renders the
same text with the markup some types take: a check for a set flag in a grid, a badge per enum
value, a
related row's display name as a link to its page when the user may open it, with its avatar, a
thumbnail asked for only when the blob lists one, and a file's name as its download link.

`@tellma/core/entity-editing` holds the edit side, which `@tellma/core/entity`, the search page
and the details page's read mode never reach statically. `tm-value-editor` takes the control a value's type takes inside a `tm-form-field`, bound to a
Signal Forms field: text, a textarea beyond 255 characters, numbers (decimals and longs held as
exact text; text that reads as no number, or as more digits than a number holds, keeps the
field's value and holds the field invalid, so a form's save waits), a checkbox, a date picker, a select per enum, and the image and file pickers, which
check the file against its kind, crop a cover-square image to its square, and upload as soon as
it is picked. A related row, by its navigation or a value that names a target, takes the entity
field, and a list of them the entity list field. A value the server owns (a navigation carries its
key's ownership), an instant and a type with no control show read-only; a write-once value edits
only while the record is created. A form that provides `TmUploads` sees every upload in flight, to
hold its save until they settle; each upload is timed as `tm.details.upload { outcome }`, `ok`,
`rejected` (a file its kind's policy or the server refuses) or `error`.

`tmGridColumnFor(column)` makes the read-only grid column of a plan's column: a search grid's
reads the plan's rows by column key and sorts when the column orders; a form's grid that does not
edit (`rows: 'model'`) reads the model's rows by their JSON names. `@tellma/core/entity-editing`'s
`tmEditableGridColumnFor(column)` makes the column of a form's child grid, which reads the model's
rows by their JSON names and edits only the root values the user writes. A
multilingual group there edits the active language's slot, so a host that makes the config in a
computed follows a language switch. A root navigation there edits its key through the target's
picker binding with the column's filter: the cell shows the display name, its prefix and name
each in its own isolate, and a paste resolves its names in one query, or in as few as the server's
filter limits allow (its length, 512 items in a list, and the parameters its literals take), four
at a time at most; the paste's code loads on the first paste. A name no filter can carry (longer
than the filter, or a number longer than the server reads) is not found without a query; a
failed query leaves only its own names to retry, by pasting again; and a full page of rows
decides only the names it shows several rows for, the others being read again in smaller
queries, so a name whose own page is full is ambiguous rather than guessed.

### Entity pickers

`@tellma/core/entity-editing`'s `TmEntityPickers.binding(entity, options)` turns `@tellma/core-ui`'s entity picker into a picker
of an entity: every member binds to the picker's input of the same name, or to a grid entity
column's.

- **Search.** It reads `{segment}/query` 20 rows at a time (with one more to know whether there
  are more): the key, the display name's and the description's columns, the text without bidi
  controls, trimmed and capped at the entity's longest search, the declared picker filter and the
  field's as separate leaves, ordered by the declared order or the display name. A cacheable
  entity with no filter searches its cached list instead, at once and offline: its active rows
  whose display name or searchable columns hold the folded text (a column the
  server searches from its start, from its start; any other anywhere), or that the findable rule
  finds (`1101 - Cash`, an integer source or prefix in any digits, `#7`, or the id),
  by display name. While the list is absent, the server answers.
- **Rows.** `itemLabel` is the display name, `itemLabelParts` its prefix and name apart, and
  `itemDescription` the second line: the declared description paths, else the natural keys the
  name does not show and a tree's parent. A target with nothing to describe shows one line.
  `displayWith` names a chosen id and reads an unknown one.
- **Pages.** Advanced search is offered when the user may query the entity; Create and Edit when
  they may save it and it has a details page, Create unless turned off (by the options or the
  declaration's `picker.create`), Edit only to a single picker. Each opens `TmLazyPickerPage`,
  which loads the search page's or the details page's picker mode inside the modal, with
  `{ entity, filter, kind }` as its context: advanced search the search family's, Create and Edit
  the details family's. Each family adds its own half to the internal `ɵTM_PICKER_PAGES`
  multi-provider (`@tellma/core/entity`'s, so a family provides it without reaching the editors), so neither replaces the other, with an `import()` of its own entry point, which
  this one never reaches statically; a later provider of the same half wins. Both halves are
  provided at the root environment injector, in the app's providers: `TmModal` opens its dialogs
  without an injector of their own, so a provider on a route or a component is never seen. Until
  a family ships, its page says it is not available.

```ts
readonly parent = inject(TmEntityPickers).binding('gl.Center', { filter: signal("CenterType = 'Abstract'") });
```

Forms rarely bind it by hand: `tm-entity-field` and `tm-entity-multi-field` are Signal Forms value
controls over the picker and the multi-picker, which `tm-form-field` labels and describes as it
does the bare picker. Bound to a form field, the entity field's text that names no row holds the
field invalid; a required entity list field holds an empty list invalid, which Signal Forms'
`required()` does not. Where the user may not query the entity, either field is read-only with
its rows' names. `@tellma/core-testing` has `TmEntityFieldHarness` and
`TmEntityMultiFieldHarness`.

```html
<tm-form-field label="Parent">
  <tm-entity-field entity="gl.Center" [formField]="form.parentId" filter="CenterType = 'Abstract'" />
</tm-form-field>
```

### Entity actions

`TmEntityActions` runs an entity's actions from their metadata, so the details page and the
search page's bulk actions build the same requests. `run(entity, action, ids, options)` posts to
`{segment}/{action}` through `TmApi.write`: an action that returns entities takes `{ ids,
returnEntities, include, arguments }` (`include`, the entity's extras by default, only while
`returnEntities`, which is true by default), a single-target one `{ id, arguments }`, any other
`{ ids, arguments }`. It resolves to the outcome: the entities, the action's own result, a
background job (an own result that is exactly `{ jobId, resourceId }`, the server's 202
`JobAccepted`), or `declined`. The run's code, like the dialogs', loads on first use: a page's
first frame only lists the actions. A chunk that cannot load rejects as an `offline` `TmApiError`
(code `network`), as a call that never reached the server. The busy overlay and a destructive action's confirmation are the
caller's, which knows whether its trigger is still on screen; `confirmation(entity, action, n)`
gives the confirmation to ask, the declaration's or "Run “{action}” on {n} items?" with "This
can't be undone.".

```ts
const outcome = await inject(TmEntityActions).dialog('acme.Customer', 'set-credit-limit', [77]);
// posts customers/set-credit-limit { ids: [77], returnEntities: true, include: ['permissions'], arguments: { creditLimit: '250000' } }
```

- **Dialogs.** `dialog(...)` opens the dialog an action with arguments takes, loaded on first use:
  the declaration's `dialog`, else one generated from the metadata's `fields`, each in a
  `tm-form-field` with its `tm-value-editor` (a picker for a field with a `target`), required per
  the field, and Cancel beside the action's button (`danger` when destructive). An action with no
  arguments and no declared dialog runs at once. A declared dialog injects its context with
  `injectTmActionDialog()`: the rows, the invoker's `initial` arguments, `running`, `close`, `guard`, and
  `run(args, { form, keepOpen, ids, rethrow, failed, report })`, which runs under the busy overlay, shows the
  action's button pending, and closes with the outcome unless `keepOpen`; `dialog()` resolves to
  the last successful run's outcome however the dialog then closes, and `null` only when nothing
  ran. The server's errors at `arguments.*` land on `form`'s fields by the error-path walk and
  clear as each field is edited; the generated form records each with the value it was sent for,
  so it shows while the field holds that value and every one clears as the next run starts. A
  required yes/no argument takes "no" as an answer. Every other error lists in an alert atop the
  dialog with the call's reference, a row's (`ids[i]`) under its display name, except the kinds
  `rethrow` names, which reject for the dialog to read; a write whose answer never came reads as
  unconfirmed, apart from one never sent. An action that committed and lost its result
  (`committed-result-lost`) closes the dialog whatever `keepOpen` and `rethrow` say, so nothing runs
  it again, and `dialog()` rejects with the error for the opener to show, as `run()` does. A
  declined warning keeps the dialog open. `run`'s `failed` is told each failure the dialog shows,
  such as for the dialog's telemetry, and its `report` gives the outcome the dialog reports in place
  of the run's, whether the run closes it or a later close does, so a dialog that shows a secret
  keeps it to itself. `guard(check, unsaved)` asks `check` before the user's ways of closing the dialog
  (its close button, Escape, the backdrop); `close()` is never guarded. `unsaved` says whether the
  dialog holds input, so that a page whose code fails to load may reload when it holds none; a
  dialog that passes none keeps the page from reloading. The generated form says it by itself.
- **Which actions appear.** `offered(entity, { record, bulk })` lists the entity's own actions,
  not built in, that take no arguments, declare a dialog, or list fields that each take a control,
  that the declaration's `visible` admits for the record, those the declaration lists first, in its
  order, then the rest in the metadata's; a selection (`bulk`) leaves out
  single-target actions and those declared `bulk: false`, and reads no `visible`. Whether the user
  may run each stays the caller's to show, disabled with `TmPermissions.disabledReason`. In
  development the actions no page can offer are named once per entity, unless the declaration
  lists them (`{ name: 'preferences/set', visible: () => false }` leaves one out on purpose).
- **Warnings.** `TmConfirmations.run(send, { entity, ids, confirmations })` sends a write and,
  on a 409 `confirmation-required`, loads its alert dialog: "Confirm to continue", each warning's
  message through `TmServerText` with up to five of its rows by display name, Cancel (focused),
  and Continue, which resends with the confirmed keys as `Tellma-Confirm`. When the warnings name
  fewer rows than `ids` holds, "Continue without these {n}" resends the others through the
  attempt's `skip`. Cancel resolves `null`; a fifth warning in one run, or more than 16 keys,
  fails as a `server` error. Every action runs through it. `answered` hears each answer to the
  dialog (`continue`, `skip` or `cancel`, with how many warnings it listed), such as for a page's
  telemetry; `TmEntityActions.run` and `dialog` pass it on from their options.
- **Error paths** (`@tellma/core/error-paths`). `tmSplitErrorPath('entities[0].lines[1].amount')` splits a server path into
  `['entities', 0, 'lines', 1, 'amount']`; `tmWalkErrorPath(form, segments, { entity, entities })`
  follows the segments through a Signal Forms tree by the wire's names, each child collection
  giving the next entity, and returns the field, the PascalCase path and the entity, or the
  deepest field reached when a segment does not resolve.

### The details page

`@tellma/core/details` holds the page every entity record opens in. The route host loads it with
the first details route and renders `TmDetailsHost` with the entity, the route's id (or none on
`new`) and `?clone=`; the host loads the entity's declared `details` layout and renders it in the
page's band, under a header the host owns: the crumb back to the entity's search page, the
record's display name (the entity's singular while it loads, "New {entity}" in create mode), the
Active or Inactive badge of an activatable entity, Edit, New, Refresh and the Actions menu, and
Save and Cancel in edit mode. Edit and New are disabled with `TmPermissions.disabledReason` when the
user lacks Save, and Edit is disabled again by the record's own refusals in the `permissions` extra.

```ts
tmEntity('acme.Customer', { details: () => import('./customers/customer-details') });

// customer-details.ts: the body alone; the host owns the record, its modes and its header.
export default class CustomerDetails {
  protected readonly details = injectTmDetails<Customer>();
  // details.entity(), details.model(), details.form, details.mode(), details.can.edit() …
}
```

- **The read.** One read per record key and refresh, `{segment}/get` with `include` naming every
  extra the entity declares. While a read is out and a record is already held (a refresh, a step
  to another record, a return to a stale one), the held record stays on screen under a progress
  bar, the band is `aria-busy` and Edit is disabled; `refresh({ quiet: true })` reads with none of
  these, and an Edit pressed meanwhile starts from the record that read brings.
  With nothing held the layout renders over an empty record, busy. A read that fails replaces the
  body with `tm-error-state`, whose way out to the entity's search page is named by its plural.
- **The record.** One Signal Forms form over the working copy, per record. Edit sends nothing: it
  keeps the server copy as the base, makes it the working copy and focuses the first registered
  field. A write through the form or `update(recipe)` copies the objects on its path, so the
  record is dirty when the working copy is another object than the base, while a grid's cell holds
  text that is not in the copy yet, or while a picked file is held that no field has yet: one that
  still uploads, or whose upload failed and waits for a retry. Cancel asks "Discard changes?" when
  dirty, from the dialogs' chunk, which loads as the edit starts, then puts the base back and sends
  nothing. If that chunk cannot load, the edit stays: offline, `TmErrorPresenter` says so; online, the
  press's toast says that a reload is needed, once the changes are saved, and the next Cancel loads
  the chunk again under another address, so no new document is needed when the network is back.
- **A new record.** `new` starts in create mode from the entity's defaults (every child
  collection empty, every non-nullable flag the client writes `false`, then the declaration's
  `defaults()`), sending nothing; Cancel leaves the page, Back when the app opened another page
  before it, else to the search page. `new?clone={id}` reads that record and starts from its
  copy, stripped of its key, the members the server writes and its blobs, its child rows numbered
  as new rows, then passed through the declaration's `clone(copy, source)`.
- **The form's own rules.** The declaration's `validate` is a loader, such as
  `() => import('./customer-rules')`, of a Signal Forms schema function. The page loads it beside
  the layout and renders the layout once both are in hand; the form applies it after the
  platform's rules, so it adds rules and never weakens one, and its imports of
  `@angular/forms/signals` stay out of the first load. A load that fails, or that resolves
  without rules, is the layout's failure: the error state shows, and Try again loads both.
- **Images and files.** A `tm-field` over an image or a file edits it through the value editor:
  the file is checked against its kind when picked, a cover-square image is cropped, and the file
  uploads at once with a progress ring through the record's `TmUploads`, so Save waits until it
  settles, even in an edit with no other change; Cancel aborts it and ignores a result arriving
  after. A failed upload stops Save: nothing is written while a file waits to be tried again or
  removed, or when an upload Save waited for fails; the edit stays, the page says why, and the
  error summary lists each such file until it is tried again or removed. The staged blob previews through its URL; a refusal (`blob-rejected`) shows the
  server's reason on the field, any other failure offers Try again, and Remove clears the value.
- **Child collections.** `<tm-child-grid collection="Lines" [columns]="['Center', 'Amount']" />`
  shows a child collection in one grid bound to `form.<collection>`, read-only in view mode (a
  navigation as its link) and edited in place in edit and create mode, where its placeholder row
  adds rows `{ id: −n, ...defaults() }`. Its frame's height is set when the record lands, never
  while typing; view mode reserves the placeholder row and the status band, so the frame's box is
  the same in view mode, in Edit and after Cancel. `[totals]` adds exact decimal totals under it. The grid
  loads in its own chunk once its placeholder, of the same geometry, enters the viewport
  (prefetched once the browser is idle), and registers the collection with the page once its rows
  render, so a save error can `reveal()` a row and column.
  `<tm-child-files collection="Attachments" file="File" caption="Caption" />` shows a collection
  of files as chips that download (a plain click previews), loaded the same way, behind a
  placeholder while the record loads; its rows' errors reach the card and tab; in edit mode its
  drop zone adds a row per file at once and uploads it under the row's file path, each row with
  its progress, errors, retry and inline caption; a file the server refuses leaves the list, its
  reason shown with the drop zone's refusals. When the edit side fails to load, the grid and the
  list say so in edit mode, with Try again. Both load through `when` triggers rather than
  `on viewport` and `on idle`, whose code would ride every app's first frame in `@angular/core`.
- **Save.** Save refuses while a registered collection holds a cell that is still being looked up or
  whose text its grid rejected, since the copy has that cell's cleared value: the summary lists each
  such cell and goes to it. Save checks the form on the client, then sends one write (the base's `modifiedAt`
  as its stamp, `Check` concurrency; a create sends no key and no stamp) through the confirmation
  loop under the busy overlay, which blocks the page in the click's frame and shows its scrim
  after 200 ms. The saved read-back becomes the server copy in view mode, the page says "Saved"
  and focuses Edit, and the entity's remembered lists go stale; a create replaces its URL with
  the new record's (or the declaration's `createdUrl`), which renders the saved copy with no read.
  A clean edit sends nothing. The save flow loads in its own chunk as the record enters edit or
  create mode.
- **Errors.** Client errors and a 422's items show on their fields (a server error while its field
  keeps the value it was saved with) and in the error summary in the status strip, which opens
  expanded with focus on its heading, lists ten items and counts the rest, and marks an item
  "Fixed" in place once its error clears; an item goes to its field, or reveals its child row's
  cell. A problem on a tab not yet visited renders every tab's content first, so its fields and
  dots show. A 409 for a newer version asks through `TmDetailsDialogs.conflict()` (Reload, or
  Overwrite, which sends the same record again with `Override` and the warnings' keys confirmed
  so far); a 404 on an update asks through `deleted()`, whose Discard changes goes to the search
  page; every other failure goes to `TmErrorPresenter` with the edit kept, Try again saving again
  only where the server proved that nothing committed. Cancel clears the server errors and the summary.
- **The record's actions.** Every action the metadata offers on the record is a page action, so
  the toolbar, the Actions menu, the shortcuts and the assistant are views of the same ones:
  Clone; Activate or Deactivate by the record's state on an activatable entity; Delete, and Delete
  with descendants on a tree; and the entity's own actions as `<schema>.<entity-kebab>.<action>`,
  in the declaration's order, where `button: true` promotes one to the toolbar and `visible`
  hides it. Each is enabled in view mode over the routed record once it shows, a refresh of it
  included, and disabled while a step loads another or a write runs (a dialog's included, and
  from the invocation on, so Edit waits too); one runs at a time. A disabled one says why, the
  first that applies: the tenant's read-only or
  frozen state, the missing grant, then the record's own refusal in the `permissions` extra
  (`outside-filter` names the permission; any other reason is a server code, such as
  `Schedules.BuiltInImmutable`, read as its resource with `.` as `_`). The menu groups
  them (the record's, the entity's own, then the deletes); below `lg`, New and the promoted
  actions move into its first group. Delete asks first, then writes under the busy overlay at
  once, marks the lists stale, forgets the record's snapshot, replaces the page with the list's
  and says "{Entity} deleted."; Activate and Deactivate take the write's read-back as the server
  copy; an entity action runs at once or in its dialog (generated, or declared), then takes its
  read-back or reads the record again (and reads again when a read-back lands over a refresh),
  and a background job it starts toasts. An action whose
  label exists only as the metadata's fallback shows that fallback everywhere, its question's
  button included. Their code loads just after the first frame, which holds the places of the
  declaration's promoted buttons and the Actions trigger, and what they run loads on first use.
  If that code cannot load, New stays on the toolbar at every width and the trigger says the
  page is offline.
- **Leaving.** `tmLeaveGuard({ dirty, busy, discard })` asks "Leave without saving?" through
  `TmDetailsDialogs.leave()` on a router navigation away from a dirty page (Discard changes clears
  the draft and leaves; Stay keeps the page and the history), refuses while a write runs, and
  leaves a clean page silently; the host's own navigations pass. The browser asks before unloading
  only while a write is in flight. A navigation whose state carries `tmPageFocus: false` moves no
  focus, so the saved record's page can focus Edit.
- **Other sources.** A settings page renders `<tm-details-page [source]="source" [layout]="layout" />`
  over a `TmDetailsSource` of its own, with the same lifecycle and header, unrouted. `hatch` lets
  its layout fill the band as a page hatch does, `header="compact"` gives it the compact header a
  hatch declares (one title row ending in the page's action bar, which shows the page's primary
  actions in every mode), `[crumb]` draws a link above the title (the
  record's title unless it says), and `[savedAnnouncement]` is what a create's save says as it
  lands on the page, in place of "Saved". A layout's `edit({ quiet: true })` enters edit mode with
  no announcement and no focus move, and `update(recipe, { seed: true })` writes a new record's
  starting values, such as a hatch's query, into the base too, so the record opens clean.
- **A page hatch.** `details: { page, create?, edit?: 'page', refresh?: 'page', header?, createdUrl? }`
  renders `page` as the whole body region in place of the card columns, filling the band and
  scrolling with it, with the route's query parameters bound to the inputs it declares. The
  record, its modes and its header stay the host's. A hatch may register a page context of its
  own kind, such as `report`, which stays the routed one through every mode change, with the
  host's actions after its own. `edit: 'page'` means the page edits elsewhere: no Edit, no
  `details.edit`, `edit()` does nothing and the record's edit drafts are left to the page that
  edits, while a `tm-details-page` over the same entity on another route still enters edit mode.
  `refresh: 'page'` means the hatch registers its own `<kind>.refresh`, which calls `refresh()`:
  no `details.refresh` registers, and the toolbar's Refresh button (or the compact bar) runs the
  hatch's action, never shown twice. `header: 'compact'` draws one title row: the crumb, the
  title, Inactive alone among the badges, and `tm-page-action-bar` at its end, which shows the
  primary actions as buttons in their order (labelled from `md` and icon-only below it, by the
  header's container query; the first two alone below `sm`) and a More actions menu in the
  record menu's groups: Edit (or, under `edit: 'page'`, the hatch's own `*.edit` menu action) and
  New (a link), Clone and Activate or Deactivate, the entity's own
  (promoted ones included) with the hatch's menu actions, then Delete. Save and Cancel join the
  bar in edit mode, where Refresh leaves it; in view mode they stay registered, disabled, so
  `Mod+S` never opens the browser's save dialog. After Save or Cancel, focus goes to Edit, or under
  the compact header to the More actions trigger, and to the title when neither can take it. A hatch's
  `<ng-template tmDetailsHeaderBand>` renders under the title row, such as a report's
  parameters; there is no toolbar row and no pager. A hatch renders no `tm-details-aside`
  (development says so). The bar's buttons and menu load just after the first frame, which holds
  their places with disabled buttons of the same geometry, the trigger included even when the menu
  is empty; when their code cannot load, the
  primary actions stay usable as plain buttons and the trigger says the page is offline.
- **Paging through search results.** A record the search page opened carries the page's state key
  and its list page in its navigation's state (`tmFrom`, `tmPage`); the host then loads the pager
  in its own chunk, which the search page starts loading as it opens the row, and shows the record's position in the results ("52 / 293", "52 / 10,000+")
  with Previous and Next, the page actions `details.previous` and `details.next` (Alt+PageUp,
  Alt+PageDown) in view mode. A step within the page pushes one history entry per record and
  remembers the search snapshot with the record highlighted; a step across an edge reads the
  neighbour page through the snapshot's own request (its select, filters and order) under the
  progress bar, refusing another step until it lands, and remembers it as a new snapshot that
  supersedes the list's entry, so a jump back to that entry lands on the page the user ended on.
  Back across an edge reads the entry's page again. A snapshot with no request pages within its
  ids; an empty or failed neighbour page disables its arrow; a neighbour deleted since shows the
  not-found state with the pager live. The crumb links to the snapshot's list.
- **Create… and Edit… in a picker.** An entity field's Create… and Edit… open the entity's details
  page in a large modal (`TmLazyPickerPage` loads it from this entry point): Create starts from the
  entity's defaults with the typed text in the display name's active slot, Edit opens the record in
  edit mode at once, and Save closes the modal with the saved record, which the field takes. A
  record gone closes it with none; Cancel, Escape, the close button and the backdrop ask first
  while there are changes. The page keeps no draft or page state, pages through nothing, follows
  no child-row link, and its child grids take ids of their own (`picker.details:…`, and
  `picker.2.details:…` in a picker modal opened from inside one).
- **Page context.** The page publishes its context from the state it holds, in a chunk of its own:
  kind `details` (or `settings` from a settings source, with its category), the route template,
  the title, the status, the record's id, mode, dirty state, tabs and child row, the grid shown,
  the error summary's items with PascalCase paths and the read or write failure with its trace
  id, and the page actions; the picker's page publishes an overlay `details` context. Until that
  chunk lands, the page stands for itself with a minimal context of the same kind, route, title,
  status and state. The concurrency, deletion and leave questions, the action dialog and the
  confirmation dialog each publish an overlay `details` context while open (`dialog:conflict`,
  `dialog:deleted`, `dialog:leave`, `dialog:action`, `dialog:confirmation`), with their choices or
  the action and its rows as their state, and the action dialog's last failure as its error. In edit and
  create mode it adds the form: every registered field and child-grid cell with its label, value,
  errors and whether it is editable, and `propose(path, value)`, which writes a value through the
  field's node, refusing view mode and a read-only node, and marks the field with a glyph until
  the user edits it. Nothing is saved.
- **Testing.** `TmDetailsPageHarness` in `@tellma/core-testing` reads and drives the header, the
  mode, the pager (`getPager()`, `isPagerShown()`), the progress bar and the error state, opens the Actions menu (`openActions()`), finds a
  promoted action's button (`getActionButton(id)`), tells whether the toolbar row shows
  (`hasToolbar()`), reads the compact header's band (`getHeaderBand()`), hands out its action bar
  (`getActionBar()`, a `TmPageActionBarHarness`, which reads the buttons and opens the More
  actions menu), and hands out the error summary
  (`TmDetailsSummaryHarness`); `TmChildGridHarness` reads a child grid's frame,
  state, height and totals and hands out its grid; `tmFakeDetails()` gives a layout test a real record
  state over a fake host, with `providers` to give the layout and `rules` for the form's own rules.

### Strings of a lazy entry point

Strings that only a lazily loaded entry point reads ship with it, never in the primary's English
table, so they weigh nothing on the first frame. The entry point registers its English table
under a scope of `tm` once, before its first message resolves:

```ts
inject(TmLocalization).ɵregisterStrings('value', { none: '—', fileTooLarge: 'This file is too large. The limit is {max}.' });
// l10n.ɵtext('tm.value.fileTooLarge', { max: '100 MB' }) formats as the platform's own strings do.
```

The strings merge into the English translation, so they format through the same ICU interpreter,
and a language's table that holds the same keys (a locale pack's `tm.value`) wins, English being
the fallback. A scope registers once and belongs to one entry point. `@tellma/core/entity`
registers `tm.value` when `TmFormats` is first created, and `@tellma/core/entity-editing`
registers `tm.picker` when `TmEntityPickers` is; `@tellma/core/reports` registers `tm.report` when its first host is created;
`TmEntityActions` merges its default confirmation's two keys into `tm.entity` (a scope no other
entry point registers), and the confirmation and action dialogs register `tm.confirmations` and
`tm.actionDialog` from their own chunks; the filters' and the expression editor's strings follow
the same seam. `@tellma/core/details` registers `tm.details` when its first page is created, its save flow's
chunk registers `tm.detailsSave` as it loads, and its dialogs' chunk registers `tm.detailsDialogs`; and
`@tellma/core/dashboards` registers `tm.dashboard` and its keys of `tm.home` (the greeting and the
grid's label, beside the title the route reads from the primary) when its first component is; the
dashboards page's tabs and empty states are the server's (`Core_Dashboard_Tab_All`,
`Core_Dashboard_Empty_All` and the rest), as the reports page's are, so no bundle carries them; the
stored dashboard's page registers `tm.dashboardPage` from its chunk, and its editor registers
`tm.dashboardEditor` from the editor's chunk, whose Arabic is in
`@tellma/locale-ar/dashboard-editor-strings`. `@tellma/core/attention`
registers `tm.attention` when its first service is created, its arrival toasts' chunk registers
`tm.arrivals` as it loads, and its panels' chunk registers `tm.attentionPanels`;
`@tellma/core/attention-rows` registers `tm.attentionRows` with its first service or list. `@tellma/core/attention-pages` registers `tm.attentionPages` when its first section body is created, from the body's chunk, `tm.attentionCells` when its first list cell is, and `tm.attentionJob` when the job details page's body is, from that body's chunk. `@tellma/core/admin` registers `tm.admin`'s keys of its own (the locale fields' names and default option, the user page's, its memberships' and its dialogs' strings, the role page's, beside the titles the launcher reads from the primary) and `tm.digits` when its first component is created; the Exports and Imports pages' layouts register `tm.admin.transfers`, `tm.admin.exports` and `tm.admin.imports`, the schedule page's `tm.admin.schedules` and the outgoing email page's its keys under `tm.admin.emails`, beside the primary's filter label, from their own chunks; the empty states' copy is the server's (`Core_Export_Empty`, `Core_Import_Empty`), so no bundle carries it. The seam itself costs the primary one method
and a set of the scopes registered.

Another language's strings may load by feature too. A `TmLanguageDefinition` supplies its tables
through one `strings()` loader and loads whole, or gives `strings()` only what every page shows, the
shell and its pinned bar included, and has a loader per feature in `featureStrings`: `admin`,
`attention`, `dashboardEditor`, `dashboards`, `details`, `queryex`, `reports`, `search`, `studio` and
`support`. A key that both hold keeps the text of `strings()`, whichever loads
first, and in English over what an entry point registers too, so a distribution rewords a text by
wrapping a language:

```ts
const arabic: TmLanguageDefinition = {
  ...tmArabic(),
  strings: async () => {
    const { tm, tmUi } = await tmArabic().strings!();
    return { tmUi, tm: { ...tm, search: { title: 'بحث الشركة' } } };
  },
};
```

The shared tables load at startup. An `import()` that leads into a feature goes through
`tmWithStrings`, which names the features whose components its views show:

```ts
tmEntity('acme.Customer', {
  // The layout has a <tm-report-host> on it.
  details: () => tmWithStrings(() => import('./customers/customer-details'), 'reports'),
});
```

The code and the tables load in parallel, and the promise settles once both are in, so no view
renders before its text. The load waits for the features it names, those they are built from, such as
the details fields with an administration page, and nothing else: another feature's table, lost or
on its way, never holds it up. A page of a distribution names what the page that opens it does not:
a details layout need not name `details`. A table that fails to load is asked for once more under
another address, since a browser keeps a lost module failed for the life of its document, then fails
the call as a lost chunk does; the next call tries again.

Where code reaches a feature by an `import()` that names none, registering the feature's English
starts the load, and its texts are an ellipsis until it lands; when it fails, they fall back to
English and telemetry records it (`tm.l10n.strings`). In development the console says once which
feature to name, when the app runs in a language that loads by feature.

A language switch loads the shared tables and those of every feature used since the app started,
which covers the open dialogs and overlays, and only then switches everything in one pass. A feature's
table never fails it; only the shared tables can, and the chunk below when it cannot be had under
another address either. Then every text stays in the active language, as the next section says. The platform cannot tell which of the used features are on screen, so it
waits for each to load or fail, and shows one it cannot load in English, with telemetry; the next
switch to the language asks for it again, after a switch that failed too. The scopes of each feature are in `src/l10n/tm-feature-tables.ts`,
a chunk that loads only for a language with `featureStrings`.

### A language that does not load

The app stays whole in its previous language, at a launch the device's last one. What follows depends on who asked:

- **The user picked it here.** The document loads again once, as for any press, when that may
  recover the files and loses nothing. In the turn of that reload the pick goes to the tab's session storage
  (`tm.switch`), and nothing else ever writes it there. The next document takes it out as it starts, makes it
  before its first frame, over the user's stored language, and saves it. A failure there never loads the
  document again by itself, and a pick that is known to be no longer offered, or was made by another user or in another
  tenant, is dropped.
  Where no reload may come, a sticky toast names the language and says why: offline, or a reload that could lose
  unsaved work. Its Try again loads the files in place first, which is enough for a string pack and in a browser that
  fetches a lost module again. When the module stays lost and nothing would be lost, it loads the document again.
- **The pick is no longer wanted**, since the user picked another language or calendar, another tab switched, or the user left
  the tenant: its failure ends in silence, with no reload and no toast, and a toast that stands goes, so its Try again
  never puts an older choice back. A time zone, region or digits picked after it leave it standing, and outlive it when
  another pick or another tab's switch replaces it. Such a change is saved by itself or, if the document reloads before it
  has applied, crosses the reload beside the pick, so it is made once.
- **Nobody pressed for it here**: the user's stored language, the tenant's, or another tab's switch. No
  message shows, and telemetry records the loss (`tm.l10n.strings`). Each navigation asks for the files
  again, and may load the document again once under the same rule: never after a press or a key since the files were
  asked for, over a pick of the user's own, or in a document that such a reload has just started. The
  tab's next document asks anew in any case.

The message is a chunk of its own, `src/l10n/tm-switch-failure.ts`, with its Arabic in the tables
every page has. When that chunk is lost too, the press gets the toast of any other press, from the
first bundle, whose Try again loads the document in the language it is in; so does the update's toast, after which
the user picks again. A calendar the user picks follows the same rules, and the toast names it. So does a time zone, region or digits
whose saving code is lost, under the name of the settings' section; a later choice of the same one replaces it. A change that
failed also ends, message and all, once the stored preference of its field moves, as another tab, another device or the
time-zone prompt moves it, so neither Try again nor a later reload puts it over the newer value.

`TmLocalization` keeps every change of the user's in one list, `ɵopen`, from the press until it applies or a later one
of the same field replaces it; the language and the calendar count as one field. A reload carries the list, and the next
document starts with it. `ɵfailures` counts the changes that failed. A field that shows a choice before it applies reads
the count, and goes back to what is in force as it moves.

A change does not wait for the tenant's settings, which a slow server may leave out for a while: it is saved at once, and
stands over the older choice the settings may bring. It shows at once too, but for a calendar and for a return to the
tenant's own language or calendar, which only the settings can tell. Until they arrive, any offered language and any
calendar may be picked. A language the tenant does not have stays the user's, and the tenant's own calendar shows if it
does not have the one picked.

## Dashboards and the home page

A widget type is a `tmWidget(key, …)` declaration in a feature's `widgets`: its label, icon, body
(a lazy component), default and minimum sizes, the permission its tiles require, and whether its
tiles show the status line. The core feature declares the three built-in lists:
`core.assignments-to-me` and `core.assignments-by-me`, the open assignments either way, and
`core.recents`, the recently visited pages; and `core.report`, a stored or a coded report with a
status line, whose body is the report host in widget mode, from a chunk of its own. The app's configuration check holds
the declarations to the server's emitted widget types, so a type the server does not register
fails the check. A widget (`TmDashboardWidgetModel`) places one type on a dashboard: its key, its
title, its box on twelve columns of 30 px rows, and its settings.

`tm-dashboard-grid` lays its widgets out once per set, in reading order, with `tmPackDashboard`:
it moves each tile up into the first free rows, groups the tiles that share rows into bands, and
reads each band left to right, so Tab, a screen reader and the narrow layout share one order. From
768 px of its own width the grid keeps the stored columns; below, it stacks the tiles in one
column at their stored heights; printing keeps the wide layout. A resize runs no script, since
the geometry is the global stylesheet's `styles/tm-dashboard.css`, which the home skeleton shares.
A tile is a labelled section on a flush card whose body fills it and scrolls inside it. A type no
declaration knows renders "This widget isn't available."; a type whose permission the user lacks
leaves the grid, or shows its lock with `denied="show"`, and never loads its body; a body loads
behind five skeleton rows in a busy section (`aria-busy`). Tiles of one type load its chunk once
between them, so one that fails is reported, and asks for its recovery, once; each tile that needed
it then shows client-outdated (Reload) or offline (Try again), which follow the route host's rule. A tile takes what the grid resolved for it (`TmTileModel`) and shows one view of it
(`TmTileView`); the grid reports each tile's state in `tiles`. The header never changes with
state: a list type shows its count and "View all", any other type its options menu (Refresh; none
on a denied tile or while presented), and a type with the status line reserves its row, which
shows "Updated {time}" once the body reports a result, a stale marker after a failed run over it,
and a note when totals were left out. A body reads its context with `injectTmWidget()`: its key,
type, settings, the dashboard's arguments, the mode, its size, and a tick each refresh renews; it
reports its runs back through `report`. A tile's Refresh and the grid's `refreshAll` tick it,
clearing what it shows first.

The assignment lists follow the stored assignments document live: the newest ten open rows, each
its target's link, preloaded on hover or focus; five skeleton rows before the document exists,
or, offline, a note that the rows show on reconnecting; and an empty state. Only a forced refresh
reads the document again.

The home route renders `TmHomeHost`, which renders the last `home` hatch a feature sets, else
`TmHomePage`: the greeting by the hour in the display zone with the user's name, today's date in
the user's calendar, and the grid of `TM_HOME_WIDGETS`. The
greeting's one timer waits for the next boundary in the zone, an hour at most, so a night that
springs forward delays it by no more than one wait. A hatch loads behind the home skeleton, holding
the arrival focus until it renders, and one whose chunk fails leaves the platform's home page in
its place. Hovering or focusing a recent page preloads it; preloading the home route preloads the
hatch. The host registers the `home` page context, with the three lists' rows, and times each
visit once as `tm.home.rendered`, from the route's start to the first frame with every tile's
body; opening a list's row and following "View all" are reported too.

A stored dashboard (`core.Dashboard`, declared by the core feature as `tmDashboards`) opens on the
details page, whose hatch is the dashboard page's chunk (`tmDashboardPage()`), under the compact
header. `tmDashboardModel` reads its record: the parameters, the refresh interval, and each widget
keyed `w{id}` (`n{index}` before its first save), with unparsable settings marked invalid. The
grid resolves a report tile against the record's `view` extra (a stored report's title, parameters
and denied state, which the server decides) or against the app's coded reports (whose denied state
the client decides from the securable), and titles it by its own title, then its type's, then the
report's. The report tile's body runs the host with the arguments `tmBindWidgetArguments` binds: a
fixed value as it is, an unbound parameter never, and otherwise the named or same-key dashboard
parameter; while a required one is unset, the tile waits with "Fill in {label} above" and runs
nothing. The tile's menu adds Open report, with the arguments in the URL, and Export to Excel.

The page shows the parameter bar, the reports' own, in the header's band, with "Report default"
where every tile it feeds agrees on a default. It reads the arguments from `p.*` in the address,
else from the tab's memory, else from the user's preference, and writes each change to the address
and the preference. A tile with a refresh interval (its own,
else the dashboard's) runs again on a timer from its last run's end, in a chunk of its own that
loads only when a tile has one: one timer to the earliest due tile, held while the page is hidden,
offline or edited, and caught up in reading order. Refresh reads the record and every tile again.
Leaving the page keeps each tile's result, view, run end and the arguments that fed it in the tab's
memory, so a return shows them without a run, a stale return runs them again over what they show,
and a tile whose arguments the return changed runs afresh. `?present` presents the dashboard alone:
full screen with a wake lock, no menus, no drill-through, the pointer hidden while still, and
Escape, Back or leaving full screen to exit. While presenting, the `dashboard` page context stands
in a page scope of its own that holds only Full screen and Exit presentation, so the details host's
actions and their shortcuts are out of reach. The page registers the `dashboard` page context and
its actions, and reports `tm.dashboard.*` telemetry.

In edit and create mode the page swaps the grid for the editor (`tm-dashboard-editor`), a chunk of
its own that loads when the user may edit and points at Edit or the action bar's More, or opens the
editor; the tiles it shows keep what the grid showed, with no run, and hand it back when editing
ends. The canvas lays the working copy out on the same twelve columns, each tile inert behind a
grip: the grip's arrows move the tile a column or a row (Left and Right mirrored right to left),
Shift with them resizes it, Delete removes it, and each change is announced; a pointer drag on the
grip previews the layout an animation frame at a time from the layout it began with, scrolls at
the edges, and writes once on drop, while Escape cancels it. The placement rules are pure
functions in `dashboards/src/tm-dashboard-arrange.ts`: clamp to the columns, push the tiles below
down, then compact upward. Each tile's edit menu offers Edit widget, Size (the named widths,
Taller and Shorter) and Move (Up, Down, To start, To end), and Remove. Add widget opens the
gallery, whose Reports list holds the built-in reports the user may run apart from the saved
reports the user reads, and whose Other list holds the other widget types; an added tile takes the
first column below the lowest tile and focus moves to its grip, and a report with a required
parameter that nothing feeds opens the widget's dialog. The widget's dialog edits its titles,
refresh interval, its type's settings editor (whose inputs are `TmWidgetSettingsEditorInputs`) and
the source of each report parameter: the same-key dashboard parameter, another one, a fixed value or
the report's default, which it refuses for a required parameter with no default. The dashboard's
settings dialog edits the titles, code, refresh interval and the parameters, and names the tiles a
parameter feeds before removing it. Both dialogs edit the working copy as the user types. Done keeps
what they changed; Cancel, Escape and any other way out put the working copy back as it was when the
dialog opened, the bindings a parameter's rename or removal rewrote included, and a settings editor
that writes after its dialog closed changes nothing. A refused Save's problems land on the tiles (a row's problem marks its tile, and its
summary item focuses the tile's grip), on the dialogs' fields, and in the summary, which words a
stored report the saver cannot read as `Dashboard_ReportInvisible`; the editor reports
`tm.dashboard.edited` once per operation and way, and `tm.dashboard.saved` with each Save's outcome.
`@tellma/core-testing` has a harness for the editor, its tiles, the gallery and both dialogs.

## The search page's query model

`@tellma/core/search` keeps a page's query state as plain data: a setting (the mode, the entity's
descriptor and declaration, the width class and the user's three preferences) and a state (the
canonical `TmSearchQuery`, the shown columns and their source). Pure functions over them, in
`search/src/`, give the host what it needs:

- **Opening.** `tmSearchResolve` takes the state from a snapshot that supersedes the URL, the URL,
  the page state, then the preferences and the code defaults. Back and Forward skip the page
  state. A URL cannot tell a value left out from one at its code default, so both read as left
  out, and a canonical URL reopens the state it was printed from. A drill-through list whose `#d=`
  payload is missing or malformed prints no URL and builds no request.
- **The canonical query.** `tmSearchCanonical` drops what the entity cannot have (an inactive flag
  on an entity that is not activatable, an unknown tab or custom value, a column key that does not
  resolve or that the user may not read, an `f.` value its control rejects, a size the page does
  not offer, a page past the skip window, an order on an expression column) and leaves out every
  code default. A dropped column key is reported once as `tm.entity.column-dropped`, where it
  enters the state.
- **Changes.** `tmSearchUpdate`, `tmSearchSetColumns`, `tmSearchApply` and `tmSearchResize` return
  the new state, its URL, whether the URL is pushed (a page change alone) or replaced, and the
  preferences to write.
- **The request.** `tmSearchPlan` and `tmSearchRequest` build the select plan (the shown columns,
  with the tile's paths and the tree's keys beside them) and the rows request, its leaves and
  named filters in a fixed order with their origins; `tmSearchDiagnose` maps a refused query's
  diagnostics back to those origins.

A language switch renders the held rows in the other language with no request, since a plan reads
every slot the tenant has. Two pages are read again: one ordered by a multilingual text, whose
order terms name the active slot, and one the server marked `localized`, because a filter or an
expression column reads a name in the reader's language.

## The search field

The search page's field sits at the end of the header's first row: 240 px wide from sm, 320 px
at xxl, and filling the row after the title below sm. It is a `tmSearch` input
(`@tellma/core-ui/search-input`), which searches on the leading and trailing edges of a burst of
typing, on Enter and on clear; Escape and the clear button clear it as one undoable edit. The
progress bar shows from the first key until the result for the field's text lands, and for at
least its minimum time.

- **The highlight.** The field drives the grid's highlight (`tmGridDriver`): the arrow keys, Page
  Up and Page Down move it while focus stays in the field, which names the highlighted row as its
  active descendant. A result that lands while focus is in the field highlights its first row.
- **Enter.** Over a fresh result, Enter opens the highlighted row (Mod+Enter in a new tab). Over a
  stale one it flushes the search and waits: the result for the field's text opens its first row,
  or says "No matches". A pointer press, a blur, another key or a navigation disarms the wait.
- **Type-to-search.** A printable key or a paste that nothing on the page handled, with focus
  outside any editable control and no dialog or popup open, replaces the field's text as one
  undoable edit and moves focus there. A non-editable grid leaves pastes to the page for this.
- **The anchor.** The first text change of a run keeps what showed before it: the query, its
  result and the highlighted row. Text that returns to it (an undo of an accidental key) restores
  that query with a URL replace, its rows from memory with no request, and the highlight. Any
  other change of the query, a refresh, or a move of the permissions ends the run.
- **Announcements.** The live region speaks a result's count once no key was pressed for 500 ms.

## The device time zone

`TmDeviceZone` follows the device's time zone for the signed-in user. Its check runs after the
first render at idle, on each tenant entry and whenever the tab comes into view, in a visible tab
of a tenant whose launch documents are present. It compares the device's zone, mapped through the
`core.TimeZone` aliases of the Entities chunk (`Asia/Calcutta` becomes `Asia/Kolkata`), with the
one the tenant last handled on this device. A first run, a zone that already is the display zone,
a frozen tenant and a zone at the display zone's offset now are recorded silently. Any other change
either updates the user's zone in the background, with a toast, when the per-device option is on,
or asks once in a small dialog, once the user's hands are off the keyboard and pointer (two
seconds without input, counted afresh each time the tab comes into view, however long the page was
idle before) and no other modal is open. Only one tab of the user asks or updates: each
takes the user's `zone-prompt` lock only if no tab holds it, and a tab that finds it taken checks
again once it frees, in case the holder gave up without asking.

```ts
// My settings' "Change my time zone automatically" checkbox.
const zone = inject(TmDeviceZone);
const checked = zone.auto; // this user's option on this device
await zone.setAuto(true, 'settings');
```

The option and what each tenant last handled live in one document of the store's device partition
(`zone`), which keeps at most twenty users, so they outlive a sign-out. The primary holds the
option's reading and the doors alone: the check (`tm-zone-check`), the dialog (`tm-zone-prompt`)
and the document's writes (`tm-zone-doc`) are lazy chunks. A test app checks nothing: the state
testing providers replace the check's loader with one that loads none. Telemetry names the step
and the answer, never a zone or an offset.

## Decimals

`decimal` and `long` values travel as JSON strings and stay strings: a `TmDecimal` is the value's
exact wire text, so nothing is lost to a binary double. Arithmetic and comparison go through
`TmDecimals`; the lint rule `tm/no-decimal-operators` refuses `+`, `+=`, `<`, `<=`, `>` and `>=` on a
`TmDecimal`, which would join or compare its text.

```ts
const total = TmDecimals.add(line.amount, line.tax);
if (TmDecimals.compare(total, creditLimit) > 0) { … }
```

## Telemetry and error logging

Code anywhere records events, timings and errors through `TmTelemetry`, and nothing awaits it.
Names read `<scope>.<area>.<event>` (`tm.api.slow`, `acme.credit-exposure.run`); properties are at
most 16 flat numbers, booleans and codes. In development a malformed name or property throws a
`TmTelemetryError`, and every item is written to `console.debug('[tm]', …)`; in production the
item or property is dropped and counted into the next `tm.telemetry.dropped`. The lint rule
`tm/telemetry-names` checks the literal names and page action ids where they are written.

The root service is a thin front that stamps each call with the time and the tenant, page and
recent requests it saw, and holds it. The pipeline behind it is a
lazy chunk of the primary (`tm-telemetry-pipeline`), which the app's startup loads at idle after
the first render and which takes the held calls in order. It adds the envelope (the UI version,
the tab, each item's tenant and the routed page's `route` and `pageKind`), samples per tab by the
distribution's `sampleRate`, keeps the last 100 items in `recent`, and queues the rest within a
cap of 200, dropping the oldest item that is not an error first. The queue flushes at 50 items,
30 s after its first item, 1 s after an error, when the tab hides or on `pagehide` (one batch for
both), on a
tenant switch, when a hold lifts and on `flush()`. Each flush sends one tenant's items per batch,
at most 100 items and 16 KB, one batch a second, through `TmApi.send`. It holds while offline,
without an active session or before the UI version is known, and sends nothing when the
distribution turns telemetry off.

`provideTellma` installs `TmErrorHandler` as Angular's `ErrorHandler`. Every error it receives, and
every `TmTelemetry.error`, is logged to the console and becomes one `tm.error.captured` item whose
`source` is `render`, `global` (the browser's uncaught errors and rejections) or `api` (the error
presenter). Global noise is filtered (a cancelled or unauthenticated request, the `ResizeObserver`
loop notice) and an error from another origin's script counts as dropped. A failed dynamic import
is a `ChunkLoadError`. Messages pass five masks (URLs, e-mail addresses, quoted text that is not an
identifier, digits, non-ASCII text) and a cap of 200 characters; a request error ships no message.
Stacks keep 30 frames and 4 KB, each URL reduced to its file name. Each fingerprint
(`TypeError@chunk-K3J7Q2M9.js:1:2345`, or `TmApiError@server.internal` for a request error, by
its kind and code) is sent once per 10 minutes, and 30 error items at most per
10 minutes; the last 50 records are kept for the support dump.

An injector whose app never starts the pipeline, a unit test's, keeps at most 1,000 calls and sends
nothing. Tests replace the service with `@tellma/core-testing`'s `TmFakeTelemetry`.

The platform measures itself through the same service:

- **Page visits.** Each routed page is one sampled `tm.page.visit` timing, from its navigation (or
  the document's time origin for the first route) to the next navigation or `pagehide`. Its `ms`
  runs to the page context's first status away from `loading`, its `chromeMs` to the first paint
  after the context registers; `entry` is `load` or `navigation`, and `outcome` is `ready`,
  `error`, or `left` for a page left before its data arrived. A navigation that renders a route
  but registers no context, such as the launch page's redirect, passes its start to the next
  visit; one abandoned in a guard or a resolver is reported as `left`.
- **The load's paints.** A lazy chunk (`tm-load-metrics`), loaded at idle, observes the paint
  timeline with `buffered: true` and emits one sampled `tm.vitals.load` (`ttfbMs`, `fcpMs`,
  `lcpMs`, `navigationType`, and `controlled` when a service worker handled the navigation's
  request) at the first input or when the page is hidden. A metric the browser lacks is left out,
  never sent as zero.
- **Request outcomes.** The pipeline reads the request log on every change. Each flush sends one
  unsampled `tm.api.requests` per tenant and route for the 20 busiest routes of its window (counts
  by outcome, the sum and maximum of the durations, the calls over 1 s and 3 s, the background
  ones); a request that reached 3 s becomes one `tm.api.slow` with its trace id as it settles, or
  as the page is hidden while it is pending, at most 20 a tab per 10 minutes.

## The request log and Copy diagnostics

`TmRequestLog` keeps the tab's last 100 requests, newest first, in `recent`: the HTTP layer begins
each entry as it sends and ends it as the request settles, and a pending request turns `slow` at
3 s. Each answer's `Tellma-Build` goes to `TmAppVersion`, which holds the running build's identity
(the UI version from the client metadata, its `display` form and `label` with the abbreviated
commit, the platform's and the features' versions) and orders another build against it by SemVer
precedence, ignoring the build metadata; `serverNewer` holds while the last server build seen is
newer.

`diagnosticsText()` is the plain-text block support reads: the versions, the tenant, tab, locale,
calendar and connection, the routed page and its dialogs, and the last requests with their trace
ids. It is English with Latin digits in every UI language, with local times and the offset in its
header, and holds no bidi control. `copy()` writes it to the clipboard synchronously, so call it in
the user's gesture, and toasts the outcome once; `Mod+Alt+Shift+D` copies it from anywhere, in
fields and over modals, from the app's first page on.

## Report a problem and the support dump

`TmSupport` is the support tools' facade, in the primary so that an error dialog, the session menu
and About can call it before the tools load. `open()` takes the snapshot of the page and its
dialogs and opens the support dialog in the caller's frame, with a placeholder in the dialog's
final size until `@tellma/core/support` lands; when that entry point cannot load, the dialog says
so and names Copy diagnostics' shortcut, which still works. `downloadDump()` downloads the
diagnostic file, never with page data, and settles once the download has started. Presses made
before the tools land collapse to one of each kind, the last. `canSend` holds while a request could reach support:
support enabled in the distribution, a live member of an active tenant online in a live session.
The app's startup preloads the small host chunk that opens the dialog when the browser first goes
idle, so even the first press opens the dialog in its own frame.

The dump is one JSON document, at most 2 MB: the builds and the browser, the tenant, the page's
address and its contexts (with page data only when the user includes it), the storage estimate,
the last requests, telemetry events and errors, and the registered sections. Built on a tenant's
routes, it keeps that tenant's requests, telemetry, errors, draft keys and page-state keys, and
those that name no tenant, so a tab that visited another tenant never hands its records over. Over the cap it
drops, in order, the visible rows, the telemetry, the page data and the sections, each only while
the dump is still over, and names each step that dropped something. It never holds the stored documents, cookies, web storage or the user's
profile. A feature adds a section with `registerDumpSection(name, read, destroyRef)`: a short
lowercase name, a read that returns plain JSON within 64 KB, which the dump calls once (a read
that throws is recorded as `{ "error": "<class>" }` under the section's name, and one over 64 KB as
`{ "truncated": true }`), and the `DestroyRef` that ends it; without one, the section lasts as long as the
app. The client state's section, `state`, is the platform's: the facade adds it when the host
chunk lands, and no feature may take its name.

## Seams

`TmRequestLog` is an abstract class provided in root, whose default is the app's ring of the last
100 requests; a spec may provide a recording log in its place. `@tellma/core-testing` puts
`TmFakeApi` behind `TmApi` and `TmFakeTelemetry` behind `TmTelemetry`.

The HTTP layer reaches three services that arrive later through internal seams in `src/api/`, each
with a default that is correct until its owner replaces it: the request locale (the document's
language and no calendar, until the localization service), the cache refresher (nothing cached, so
nothing to revalidate), and the worker's update check, which loads `@tellma/core/updates` on its
first call (`disabled` in an app without it, as a test app, and `unreachable` when it cannot load).
The sync's refusals that end a tenant's use go through one more to the error presenter, which
they load through the same loader as the route's `client-outdated` view.

The route host reads one more: the platform's text, which reads the loaded string packs and
client tables until the localization service replaces it. A page's `securable` gate asks
`TmPermissions`.

## Import rules

Static imports between entry points follow one graph, always through `@tellma/core/<entry point>`
and never a relative path: the primary imports no other entry point, `/attention` only the
primary, `/shell` the primary and `/attention`, and no eager entry point imports a lazy one. A
shared entry point (`/private`, `/search-normalize`, `/error-paths`, `/attention-rows`) loads with whichever code imports it: every
entry point but the primary and the shared ones may import it, so the primary never carries it.
Dynamic `import()` and `import type` cross any boundary, and a spec may reach another entry
point's test rigs (`*.testing.util.ts`) by a relative path, since no build ships either. The lint
rule `tm/core-import-boundary` enforces the graph, and ng-packagr refuses a cycle between entry
points.

The primary reaches `/shell`, `/recents`, `/leader`, `/updates`, `/errors`, `/page-snapshot`, `/support` and `/dashboards` only through `import()` with a specifier TypeScript
does not follow, since ng-packagr would count a followed one as a cycle. The components it loads
from the shell are named in an internal contract that the shell's component map `satisfies`, so
either side's rename fails the build. A build or test that compiles the primary from sources in
this repository compiles only what its program holds, so its tsconfig also extends
`tsconfig.lazy-entry-points.json`, which lists the lazily loaded entry points.

## Budgets

Each entry point's gzipped weight, as a production app ships it after the Angular linker, has a
ceiling in `package.json` (`"tellma".budgetsInKb`), checked by `pnpm run size:check`; every raise
carries a note beside it.

The primary entry point also has the platform's cap of 58 KB at gzip level 9 on that same weight,
which `size:check` holds it to: the whole entry point, every member counted whether or not an app
uses it, its `import()`-only chunks apart. The product owner sets that cap, and raising it takes a
decision of theirs. The specs' shares of it are planning estimates, which may move between the
parts within the cap; they sum to 57.5 KB, with 0.5 KB unassigned. A distribution's
`tellma-client build` also prints the primary's code on its own app's first frame
(`corePrimaryFirstFrame`), with a level of its own: a lower bound of this weight, since an app
ships only the members it uses.

Every chunk an entry point loads with `import()`, a `@defer` block's included, has a ceiling on its
own code in `"tellma".lazyChunkBudgetsInKb`; `size:check` fails on a chunk without one.
