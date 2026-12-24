# @tellma/locale-ar

The Arabic locale pack — and the template every future locale pack copies.

A Tellma app offers Arabic with its language definition, and imports the
pack's stylesheet after the platform's:

```ts
provideTellma({ metadata: tellmaMetadata, languages: [tmEnglish(), tmArabic()], features: [] });
```

```css
@import '@tellma/core/styles.css';
@import '@tellma/locale-ar/styles.css';
```

An application on the component library alone wires the pack with one
provider instead:

```ts
providers: [provideTellmaUi(), provideTellmaLocaleAr()]
```

## What the pack contributes

- **Strings** — the library's built-in messages in Arabic
  (`strings/strings-ar.ts`, the `@tellma/locale-ar/strings` entry point),
  merged into Transloco's `ar` resources under the shared `tmUi` namespace,
  and the platform's own (`platform-strings/strings-tm-ar.ts`, under `tm`, the
  `@tellma/locale-ar/platform-strings` entry point, with the shell's part, the
  shell frame's, the tenantless shell's, the tenant picker's, the
  signed-out page's, the tenant app bar's, the session menu's, the markers'
  and the About and Shortcuts dialogs' strings, with the texts that show before their
  feature's own table loads, such as the pages' titles, in `shell-strings/strings-shell-ar.ts`, the
  `@tellma/locale-ar/shell-strings` entry point, the pinned bar's part, the
  bar's chips and controls, its menus and popover, the pin commands and the
  Manage pins dialog's strings, in `pins-strings/strings-pins-ar.ts`, the
  `@tellma/locale-ar/pins-strings` entry point, the details page's part,
  its header's buttons and badges, status lines and discard question, in
  `details-strings/strings-details-ar.ts`, the
  `@tellma/locale-ar/details-strings` entry point, the home page's and
  dashboards' part, the home page's greeting and grid label and the
  dashboard grid's tile states and built-in widgets, in
  `dashboards-strings/strings-dashboards-ar.ts`, the
  `@tellma/locale-ar/dashboards-strings` entry point, the dashboard editor's
  part, its canvas, grips, edit menu, announcements, gallery and widget and
  settings dialogs, in `dashboard-editor-strings/strings-dashboard-editor-ar.ts`,
  the `@tellma/locale-ar/dashboard-editor-strings` entry point, the report host's part,
  its states, calculation errors, footer, notice strip and parameter bar,
  with its drill-through and Excel export, the report pages (the About
  popover, the action bar, the reports page's empty states and launcher
  line) and the share and Change owner dialogs, in
  `reports-strings/strings-reports-ar.ts`, the
  `@tellma/locale-ar/reports-strings` entry point, the report studio's part,
  its panel, sections, item editor, drop hints and preview, in `studio-strings/strings-studio-ar.ts`, the
  `@tellma/locale-ar/studio-strings` entry point, the Queryex tools' part,
  the expression editor's and the path picker's strings, in
  `queryex-strings/strings-queryex-ar.ts`, the
  `@tellma/locale-ar/queryex-strings` entry point, the search page's part,
  its toolbar, states, trees, Filters popup, tiles' badges and a
  drill-through list's chips and Open in, with Excel
  export and import (the Export and Import controls, the import dialog and
  the import result view), in `search-strings/strings-search-ar.ts`, the
  `@tellma/locale-ar/search-strings` entry point, the support tools'
  part, the support dialog's and the Diagnostics panel's strings, in
  `support-strings/strings-support-ar.ts`, the
  `@tellma/locale-ar/support-strings` entry point, and the attention part,
  the bell's and the tray's panels, the assignment rows, the
  Notifications section of My settings, the Notifications and Jobs pages'
  cells and the job details page, in
  `attention-strings/strings-attention-ar.ts`, the
  `@tellma/locale-ar/attention-strings` entry point, and the stock admin
  pages' part, the locale fields' names and default option
  and the numbering systems' names, in `admin-strings/strings-admin-ar.ts`,
  the `@tellma/locale-ar/admin-strings` entry point), which `tmArabic()`
  hands the platform. The library's, the platform's, the shell's and the pinned bar's tables load
  with the language, each of the others with its feature's code, so a launch in
  Arabic downloads only what its first page shows, an app's other languages
  download none of them, and an app on the component library alone never
  downloads the platform's tables.
  Plurals carry the full Arabic ICU
  categories (one/two/few/many/other); imperative verbs conjugate for the
  addressee via the ambient `{gender}` parameter (see below).
- **Fonts** — self-hosted Noto Sans Arabic woff2 with an Arabic
  `unicode-range`, so the face downloads only when Arabic glyphs render.
  `fonts/fonts.css` carries the `@font-face`, `styles.css` imports it, with
  a rule that renders one unseen Arabic letter in `<tm-app>` while a launch
  in Arabic loads the app's scripts, so the face is there for the first text
  (a launch in another language never fetches it), and
  OFL.txt ships alongside; the pipeline fingerprints the binary like any
  other asset.

## Gendered strings

Arabic imperatives differ by addressee (أدخل / أدخلي). The strings branch on
the ambient `{gender}` ICU parameter supplied by `TM_UI_MESSAGE_CONTEXT`
(default `other` — the base form). A distribution provides one signal, e.g.
mapped from the user profile, and every visible string re-renders when it
changes.

## Writing a new pack

Copy this package's structure:

1. `strings/strings-xx.ts` — translate every key of `TM_UI_STRINGS_EN` and of the
   tables entry points ship beside it (`TM_PIVOT_STRINGS_EN` under `pivot`,
   `TM_TILES_TREE_STRINGS_EN` under `tilesTree`, `TM_CHART_STRINGS_EN` under
   `chart`, `TM_DATE_POPUP_STRINGS_EN` under `datePopup`), and the
   `gridRecovery` keys this package lists, whose English ships in a lazy chunk
   of the grid; keep the ICU categories your language needs, leaving out one
   whose words equal `other`'s; branch on `{gender}` only where grammar requires it.
2. Vendor the script's font subsets (see `tools/fonts/vendor-fonts-ar.mjs`)
   if the language needs a non-Latin face, with the rule that fetches it
   in a launch in the language; skip fonts entirely for Latin-script locales.
3. `platform-strings/strings-tm-xx.ts` — translate every key of the platform's English
   `tm` table (`tmEnglish()` in `@tellma/core`) but the `home`, `admin` and `studio` scopes; `shell-strings/strings-shell-xx.ts` —
   those three scopes' keys of that table, `admin.json`, which the JSON text rule holds in English, and the `shell`, `tenantless`, `tenantShell`, `shellOverlays`, `shellHistory`, `aboutDialog` and
   `shortcutsDialog` scopes the shell frame, the tenantless pages and the tenant
   shell register in English; `pins-strings/strings-pins-xx.ts` — the `pins`,
   `pinOverlays`, `pinCommands` and `managePins` scopes the pinned bar, its
   menus and popover, the pin commands and the Manage pins dialog register in
   English;
   `details-strings/strings-details-xx.ts` — the `details`
   scope the details page registers in English; `dashboards-strings/strings-dashboards-xx.ts` — the
   `home` and `dashboard` scopes the home page and the dashboard grid register in English; `dashboard-editor-strings/strings-dashboard-editor-xx.ts` — the
   `dashboardEditor` scope the dashboard editor registers in English; `reports-strings/strings-reports-xx.ts` — the
   `report` scope the report host and its parameter bar register in English, and the
   `reportOutput` scope its drill-through and export register with their first use, the
   `reportPage` and `reportList` scopes the report pages register, and the `sharing` scope the
   sharing dialogs register; `studio-strings/strings-studio-xx.ts` — the `studio`
   scope the report studio registers in English, but the keys the shell's table holds;
   `queryex-strings/strings-queryex-xx.ts` — the `queryex`
   and `pathPicker` scopes the expression editor and the path picker register in
   English; `search-strings/strings-search-xx.ts` — the `search`, `searchFilters`,
   `searchTiles`, `searchTree` and `searchDrill` scopes the search page and its chunks register in English,
   with the `searchTransfer`, `searchImport`, `searchImportCheck` and `importResult` scopes
   of Excel export and import;
   `support-strings/strings-support-xx.ts` — the `supportHost` and
   `support` scopes the support dialog and the Diagnostics panel register in
   English; `attention-strings/strings-attention-xx.ts` — the `attentionPanels`,
   `attentionRows`, `attentionPages`, `attentionCells` and `attentionJob`
   scopes the bell's and the tray's panels, the attention rows, the
   Notifications section, the attention list cells and the job details page
   register in English; `admin-strings/strings-admin-xx.ts` — the keys
   of the `admin` scope that the stock admin pages register in English, and the
   `digits` scope.
4. `provide-tellma-locale-xx.ts` — register the strings; `tm-xx.ts` — the
   language definition `tmXx()`, with its direction and its tables, loaded with
   `import()`: `strings` loads the `strings`, `platform-strings`,
   `shell-strings` and `pins-strings` entry points, and `featureStrings` each of the others by the
   feature it belongs to;
   `styles.css` — import the pack's fonts.
5. If the script's leading differs from Latin, add the language to the token
   preset's `leadingByLang`; if it needs a new face, add the family to the
   preset's `font.ui` stack.
