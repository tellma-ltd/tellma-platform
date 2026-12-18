# Spec amendments register

Spec edits that the platform-core run owes `docs/specs/`. No agent edits `docs/` during the run
(PROCESS.md §4 item 4). Ahmad makes one edit round for all of them once implementation is complete
(D-551). Each row names the spec section, the change, and the decision or checkpoint behind it.

Deviations accepted before 2026-12-17 sit in DECISIONS.md ("Spec amendments, for Ahmad",
"Deviations", "For Ahmad") and in each review file's Deviations section. They are swept into this
register before the edit round.

## From Ahmad's rulings of 2026-12-17 (D-549)

| Spec § | Amendment | Source | Built by |
|---|---|---|---|
| 0023 §3.1 | The icon example becomes the per-icon form: `import HandCoins from 'lucide/dist/esm/icons/hand-coins.mjs'`, with `/// <reference types="@tellma/core-tools/lucide-icons" />`, then `icons: { 'hand-coins': HandCoins }` | D-353 | PC-F108 (done) |
| 0024 §2.1 | The distribution ESLint rules gain the lucide import rule: refuse `lucide`'s index and `@lucide/*`, naming the per-icon form | D-353 | PC-F108 (done) |
| 0027 §9.4 | "Order": within each match class, a candidate matched on a label or title (either language, or a pin's or recent page's title) comes before one matched only on a synonym; each group keeps entries by section, then pins, then recent pages. Remove it from the deviations list | D-530 (1) | PC-FB10 (done) |
| 0030 §3.1 | The slots below `sm`: idle, Refresh, the view toggle and Tree/List fold into the leading group's More menu, and the trailing group is the pager alone | D-530 (2) | PC-F133 (done) |
| 0030 §3.2 | The `xs` column, and the "Reserved space" rule: below `sm` the selection bar replaces both groups, so the trailing group moves there | D-530 (2) | PC-F133 (done) |
| 0030 §12.2 | Below `sm` the selection bar spans row 2 in its full form, and a selection there lives on one page (the pager returns on Clear) | D-530 (2) | PC-F133 (done) |
| 0030 §16.1 | The Tree/List toggle's place below `sm` (in the More menu) | D-530 (2) | PC-F133 (done) |
| 0030 §16.2 | The Active-only browse tree also returns the inactive ancestors of active rows, drawn as muted context rows with an accessible "Inactive" description; the read, the pruning and the rendering change to match; a browse tree never silently drops rows | D-482 | PC-F164 (done) |
| 0015 get-by-parent-ids, activatable conjunct | Match 0030 §16.2's ancestors read (for example `IsActive OR ActiveSubtreeCount > 0`, semantics as built) | D-482 | PC-F164 (done) |
| 0023 §7.2 | Row 1's end slot grows only when it holds an item meant to grow (the search field); otherwise it is `flex: none`, pinned to the row's end | D-524 | PC-F217, PC-F197 (done) |
| 0034 §15 | Excused shift: only a title long enough to wrap row 1 at a narrow width, once the title lands | D-524 | PC-F217 (done) |
| 0035 §18 | The zero-layout-shift rule names two exceptions: the parameter band arriving with `dashboards/get` (D-518), and a title long enough to wrap row 1 at a narrow width (D-524) | D-518, D-524 | PC-F197 (done) |
| 0034 §12.2 (and §12.7 if it places the badge) | The problems badge sits in the title row's end slot at every width; the top row holds only the Definition / Preview toggle below `md` and is absent from `md` up, except that a standard report opened by a user who may not edit it keeps its read-only notice there (the notice is not an action and has no other place; PC-FB26 deviation 1, R1-2) | D-524 (4) | PC-F217 (done) |
| 0024 §10.2 | The request header table gains the `ngsw-bypass` header sent with API calls, and the rule that sends meant to outlive the page (the pagehide keepalive telemetry) stay on the worker without it | D-524 (5) | PC-F186 (done) |
| 0035 §11.4 | The held tile's shape gains `readonly stale?: boolean` | D-524 (6) | PC-F209 (done) |
| 0024 §4.4 | Describe the recovery reload (replacing `offline` at once for a lost first-party script), its guards (one per tab per window, update check first, no unsaved changes inside a page), its telemetry and its temporary nature (a Chromium bug workaround) | D-477 (2), D-514 | PC-F141 (done) |
| 0024 §4.2 | The boot script's cap is 3.15 KB, not 3 KB, while the recovery reload's guards live in it; it returns to 3 KB when the workaround is removed (PC-F249) | D-556 | PC-F141 (done) |
| 0032 §14 | The language-drift flow filters on Name2, not Name3: Acme has two languages, so the drift example names the secondary language's column | D-554 | PC-F169 (done) |
| 0029 §3 | `tmEntity` gains an optional `lazy` member (an inline `import()` of the members the first frame does not read); a declaration without it is unchanged | D-491, D-559 | PC-F168 (done) |
| 0029 §4.1 | `TmEntities.declaration(name)` answers the eager members before `load()` settles and the whole declaration after; `TM_APP_DECLARATIONS.entities` holds the eager members with a composed `lazy` | D-491, D-559 | PC-F168 (done) |
| 0024 §2.3 | The merge keeps each entity's parts and folds the merged `lazy` in feature order; an override's `lazy` composes with the earlier parts instead of replacing them | D-491, D-559 | PC-F168 (done) |
| 0024 §3.6 and Appendix A | `tmCheckAppConfig` is async and loads the lazy parts (new problem code `invalid-lazy-declaration`), with `{ skipLazyParts }` for the unbuilt startup check, which must not load the parts at boot or throw synchronously on an async result | D-491, D-559 | PC-F168 (done) |
| 0024 §2.1 | The `tm/lazy-layouts` rule also requires an entity's `lazy` member to be an inline `import()` | D-491, D-559 | PC-F168 (done) |
| 0032 §3 and §6 (with 0028 §10, 0034 §2.3, 0035 §12.1, 0026 §12.5) | The stock entity declarations are split into an eager part and a lazy part, where the sketches show one object | D-491, D-559 | PC-F168 (done) |
| 0004 §4 | The pivot tracks its body rows, and data columns past 40, by reused lane rather than by row id, as the datagrid already does; its fixed-length windows may render one row or column more than §4's formula | D-559, PC-FB32 | PC-F251 (done) |
| 0004 §16 | Under the mid-tier mobile CPU profile (4x) pivot scroll steps still take 121-136 ms: element reuse removed most of the change detection, and what remains is the browser's style, layout and paint of each new screen. Either relax §16's budget for the pivot under that profile or plan fewer or cheaper elements per screen | D-562 report, PC-FB32 deviation 5 | PC-F251 (done) |
| 0024 §6 | The app shell's CSP: `frame-ancestors 'none'` becomes `frame-ancestors 'self'` and `font-src 'self'` becomes `font-src 'self' data:`, so the app's own `blob:` frames (the email body, the PDF preview) load in every engine; the identity server keeps `frame-ancestors 'none'` and `X-Frame-Options: DENY` | D-496 | PC-F172 (done) |
