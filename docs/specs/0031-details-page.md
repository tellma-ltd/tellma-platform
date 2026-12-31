# Spec: Details Page

- **Author:** Ahmad Akra
- **Date:** 20 October 2026

**Status:** Implemented. This spec is kept in line with what ships and with what has been decided.

## Context

Every entity whose declaration has a `details` member gets one details page. An entity without one
has no details page, and nothing links to it (spec 0029 §7). The page views, edits, creates and
clones a record over one layout. A save is one blocking write, and the page has a designed answer
for every outcome.

This spec ships the host, the layout kit, the save flow and its dialogs, entity actions, drafts, the
leave guard, paging through search results, state restoration and the child-row deep link. It
builds on specs 0029 (entity model), 0025 (page state, drafts), 0026 (page context), 0024 (HTTP,
error presentation), the component library (0004, 0005, 0023) and the CRUD wire (0015–0017).

Other specs that carry parts of this design:

- spec 0010 §C.8 — `scrollToRow` with `flash` and `column`, for the deep link and the error summary.
- spec 0010 §D.12, §D.13 — `tmButton`'s `disabledReason`; instantiating an unselected tab.
- spec 0015 §5.3, §7.5, §8, §11.2 — the `permissions` extra; keyed confirmations; the `Check` and
  `Override` concurrency modes; action-argument errors under `arguments`.
- spec 0016 §3.3, §6.1, §7.3, §7.4 — what the page sends in `SaveRequest`; the `Tellma-Confirm`
  header; the error-path grammar it splits; the 409 bodies.
- spec 0018 §1.4 — Acme's `Attachments`, `related-documents`, `close` and `set-credit-limit`.
- spec 0023 §4.4, §5.4, §7.1, §7.2, §8.1 — the progress bar's hold, live overlay labels and the
  `immediate` start, the card's error dot and kept body, the header's end slots and band, the
  capped item pager.
- spec 0024 §9.2, §10.1, §10.6, §11 — `canceledNavigationResolution: 'computed'` and the page
  route's `canDeactivate`; `TmApi.fingerprint` and `write`'s `confirmations`; the `confirmation`
  error kind and `TmApiErrorKind`; the shared states and dialogs.
- spec 0025 §10, §11 — the page-state entries and drafts this page fills.
- spec 0026 §9.3 — the `details` row of the page-context table.
- spec 0027 §4.3 — the admitted page keys `F2`, `Mod+S`, `Alt+PageUp`, `Alt+PageDown`.
- spec 0028 §8.1 — the "Started in the background." toast and the "{Entity} deleted."
  announcement.
- spec 0029 §2.2, §3, §5.3, §7, §12.1 — action fields and `defaulted`, the declaration members'
  shape (`header`, `refresh`, `createdUrl`), `tm-display-name`, the rule for which entities have a
  details page, `TmPermissions.disabledReason` and the tenant's state, `TmUploads`.
- spec 0030 §4.2, §15 — `TmSearchSnapshot`, its `supersedes` member and the adoption rule.

## Goals / Non-goals

**Goals**

- A new entity's details page is one declaration member and a 17-line markup layout.
- Only the record's data waits. Every click answers in its frame, and nothing moves when the user
  clicks or types.
- Every save outcome has one designed answer. No edit is lost to a reload or an in-app navigation.
- The toolbar, the Actions menu, shortcuts and the future assistant run the same page actions.

**Non-goals (explicitly out of scope)**

- **The search page** — spec 0030.
- **Display names, descriptors, value controls, the picker binding and blob policies** — spec 0029.
- **Stock layouts** — spec 0032. **A report in a card** — spec 0034.
- **Generic components** — spec 0023. **Changes to existing components** — spec 0010.
- **Toast policy** — spec 0028.
- **The 400, 5xx, step-up and outdated-client dialogs** — spec 0024 §11.
- **Deferred:** a field-level merge on conflict; per-row capabilities beyond the `permissions`
  extra (§4.1); workflow state beyond the title-extra slot; edit history; autosave; extras loaded
  after the record.

## 1. Placement and vocabulary

`@tellma/core/details` is a lazy route entry point that holds the host, the kit and the dialogs. The
entity-action runner lives in `@tellma/core/entity`, so the search page's bulk actions share it.

Contract blocks are TypeScript and C# sketches: names and shapes are normative; imports,
documentation comments, bodies and cancellation tokens are omitted.

| Part | Exports | Loaded |
|---|---|---|
| host | `TmDetailsHost` (internal selector), `injectTmDetails`, `TmDetailsContext`, `TmDetailsSource`, `tmEntitySource`, `TmRelated`, `TmPageActionBar` (§5.4) | with the route |
| kit | `TmDetailsKit` and its parts (listed below) | with the route |
| source page | `TmDetailsPage` (§3.1) | with the route |
| editor parts | `tmLeaveGuard`, `TmDetailsDialogs` (§9, §11.3), `tmDetailsPlatformSchema` (§7.1) | with the route; dialogs on use |
| picker page | `TmDetailsPickerPage` (§15, internal) | through spec 0029 §14.4's picker-page seam |
| in `@tellma/core/entity` | `TmEntityActions`, `injectTmActionDialog`, the generated action dialog (§10.4), `TmConfirmations` and its dialog (§9.3) | shared lazy; dialogs on use |
| `@tellma/core/error-paths` | the error-path splitter and walk (§8.5), shared with the action dialog | small lazy entry point |
| `@tellma/core` (primary), types only | `TmDetailsSnapshot`, `TmDetailsDraft` | zero bytes |

- **The kit's parts.** `TmDetailsKit` bundles `TmDetailsCard`, `TmDetailsCardSection`, `TmField`,
  `TmFieldView`, `TmFieldEdit`, `TmFieldGroup`, `TmChildGrid`, `TmChildFiles`, `TmDetailsTabs`,
  `TmDetailsTab`, `TmDetailsTabContent`, `TmDetailsAside`, `TmDetailsExtra`, `TmDetailsAudit`,
  `TmDetailsTitleExtra` and `TmDetailsHeaderBand` (§5, §6).
- **Imports.** `/details` imports these statically: the primary entry point, `/entity`,
  `/attention`, `/memory`, `/drafts`, `/uploads` (the record owns the form's upload list in every
  mode), `/error-paths`, `/private`, and `@tellma/core-ui` with its secondary entry points. By
  `import()` only, it reaches `/errors` and `/entity-editing`, whose types it reads through
  `import type`. Layouts, `/admin`, `@tellma/module-gl/centers`, `/dashboards` and
  `/report-studio` import `/details` statically; the picker's pages load it dynamically.
- **Folder and scope.** `client/projects/core/tellma-core/details/`; scope `tm.details`.
- **Budget.** `/details` weighs at most 30.5 KB gzip on its own. The generated action dialog weighs
  at most 4.25 KB and every other dialog at most 4 KB, loaded on use. The save flow, the record's
  actions, drafts, restoration and paging are lazy chunks of their own, each with a budget line. A
  draft's writer (2.5 KB) loads as an edit starts, and what resumes a draft (2 KB) only on an open
  that finds one.
  The editable grid sits behind `@defer` in `tm-child-grid` (§6.4) and has its own budget line. The
  whole route stays inside spec 0024 §12's details-route budget.
- **Testing exports** (`@tellma/core-testing`): `TmDetailsPageHarness`, `TmFieldHarness`,
  `TmChildGridHarness`, and `tmFakeDetails()`, a `TmDetailsContext` for layout unit tests.

**Vocabulary**

- *Record* — what the page shows, identified by entity and id; `new` in create mode.
- *Source* — where the host reads and writes the record (§3.1). A *source page* is a page over a
  non-entity source, kind `settings`.
- *Server copy* — the record as the last read, save or action returned it (`entity()`).
- *Working copy* — the value the form edits (`model()`); in view mode, the server copy itself.
- *Base* — the server copy when edit or create began. Its `modifiedAt` is the *stamp* a save sends.
- *Dirty* — the working copy is a different object from the base (§4.2).
- *Layout* — the distribution's markup component for the body.
- *Hatch* — a `page` or `create` component that replaces the layout (§3.7).
- *Extra* — a named result set the server's details plan adds to every read (spec 0015 §5.3).
- *Band* — the scrolling body region under the header, holding the cards (§5.3). The *header band*
  is the compact header's wrapping row below its title row (§5.4).
- *Status strip* — the row between the header and the band that holds the error summary or a
  notice, drawn only while it has one (§5.3).
- *Compact header* — one title row ending in the action bar, plus the header band; no toolbar row
  and no pager (§5.4).
- *Promoted action* — an entity action declared with `button: true`, shown on the toolbar (§10.1).
- *Held record* — the record on screen while a read for the routed one runs: the same record on a
  refresh or a stale return, the previous one on a step (§3.2).
- *Snapshot* — the record's remembered page-state entry (§13). The *search snapshot* is spec 0030's
  `TmSearchSnapshot`.

## 2. What a distribution writes

The common case is one declaration member and a markup-only layout; everything else is optional.

**Example —** Acme's customer page, named by `details: () => import('./customer-details')`:

```ts
// customers/customer-details.ts — markup only; lifecycle, modes, save, errors, drafts are the host's
import { Component } from '@angular/core';
import { TmDetailsKit } from '@tellma/core/details';

@Component({
  selector: 'acme-customer-details',
  imports: [TmDetailsKit],
  template: `
    <tm-details-card>
      <tm-field path="Name" />          <!-- the multilingual group: one field per tenant language -->
      <tm-field path="Code" />
      <tm-field path="CustomerType" />
      <tm-field path="Currency" />      <!-- navigation: picker in edit mode, link in view mode -->
      <tm-field path="CreditLimit" />
    </tm-details-card>
    <tm-details-card titleKey="Acme_Customer_Contacts">
      <tm-child-grid collection="Contacts" [columns]="['Name', 'Email', 'Mobile']" />
    </tm-details-card>`,
})
export default class CustomerDetails {}
```

| Need | What the distribution writes (members per spec 0029 §3) | § |
|---|---|---|
| Values for a new record | `defaults: () => ({ customerType: 'Retail' })` | §3.6 |
| A clone that resets more | `clone: (copy, source) => ({ ...copy, code: null })` | §3.6 |
| Cross-field validation | `validate: () => import('./customer-rules')`, a file of Signal Forms rules | §7.2 |
| Value shaping before a save, collections kept in length and order | `beforeSave: (entity) => entity`, sync or async | §8.1 |
| A value computed while editing | `injectTmDetails<AcmeSalesInvoice>().update(…)` in an `effect` | §4.1 |
| A field the kit cannot render | `tmFieldEdit` and `tmFieldView` templates inside `tm-field` | §6.2 |
| A component of several fields | `hostDirectives: [TmFieldGroup]` on that component | §6.2 |
| An action as a toolbar button | `actions: [{ name: 'close', button: true, icon: 'circle-check' }]` | §10 |
| An action with its own dialog | `actions: [{ name, dialog: () => import(…) }]` | §10.4 |
| A body that is not a form | `details: { page: () => import(…), create?: … }` | §3.7 |
| A page over a non-entity source | `<tm-details-page [source]="…" [layout]="…" />` | §3.1 |

## 3. The host and its lifecycle

`TmDetailsHost` renders one record's header (§5) and body, and holds its state. It moves the record
between view, edit and create modes. It reads and writes through a source, so entity pages and
settings pages share one lifecycle.

### 3.1 Routes, sources and instances

The URL picks the record and the mode on entry. A source does the reads and writes.

| URL (spec 0024 §9.2) | Mode on entry | Request |
|---|---|---|
| `/{t}/{segment}/{id}` | view; edit when this tab holds an edit draft of the record (§11.2) | `get`, unless page state holds the record (§13) |
| `/{t}/{segment}/{id}?child=Lines:42` | view, then the child target (§14) | `get` |
| `/{t}/{segment}/new` | create: defaults, or this tab's create draft | none |
| `/{t}/{segment}/new?clone=5` | create from a clone of record 5 (§3.6) | `get` of 5, unless held |

```ts
// @tellma/core/details
interface TmDetailsSource<T> {
  readonly kind: 'details' | 'settings';             // page-context kind and action-id prefix (spec 0026 §9.3)
  readonly entity: string;                            // the descriptor the kit resolves paths against
  readonly id: Signal<TmId | null>;                   // null: create mode; a change re-keys the record
  readonly titleKey?: string;                         // a fixed title; absent: the record's display name
  readonly title?: Signal<string>;                    // a fixed title that changes while open (a settings category); wins over titleKey
  readonly pageTitle?: Signal<string>;                // the page's part of the document title; absent: the header's title
  readonly draftKey: Signal<string | null>;           // a TmDrafts.key(…) value; null keeps no draft
  read(signal: AbortSignal, options?: { readonly background?: boolean }): Promise<TmDetailsRecord<T>>; // background: passed to the API read
  write(change: { readonly model: T; readonly base: T | null; readonly concurrency: 'Check' | 'Override';
                  readonly confirmations: readonly string[] }): // the keys confirmed so far (§9.3)
    Promise<TmDetailsRecord<T>>;                      // the save (§8.2); rejects with TmApiError
  readonly writeRoute: string;                        // the write's route ('customers/save'); its fingerprint stamps a draft (§11.1)
  readonly can: { readonly edit: Signal<boolean>; readonly create: Signal<boolean>;
                  readonly delete: Signal<boolean>; readonly activate: Signal<boolean> };
  validate?(model: T): readonly TmValidationProblem[] | Promise<readonly TmValidationProblem[]>; // client checks a schema cannot express; run before write (§8.1)
  schema?(path: SchemaPathTree<T>): void;             // form rules added after the platform's and the declaration's (§7)
  readonly saveSecurable?: Signal<TmSecurableRef | null>; // spec 0024 §2.2's pair, for the step-up notice (§5.3); absent or null: none
  readonly editSecurable?: TmSecurableRef;            // the pair Edit's permission reason names (§10.1); default: saveSecurable's value
  readonly category?: Signal<string>;                 // kind 'settings': the page context's category (§16)
  readonly errorSegments?: (path: string) => readonly (string | number)[] | null; // a 422 path to model segments; default §8.5
  readonly looseMembers?: readonly string[];          // members the descriptor does not describe, walked by their wire keys
  readonly changes?: Signal<unknown>;                 // a change re-reads in view mode; in edit mode, see rebase
  rebase?(base: T): T | null;                         // edit mode, on a changes move: a new base, stamp included; null keeps it
  draftOf?(model: T, base: T): T;                     // what an edit's draft keeps (§11.1); absent: the whole working copy
  withheld?(model: T, base: T): boolean;              // the edit changed a secret that draftOf leaves out (§11.2)
  resume?(draft: T, fresh: T): { readonly model: T; readonly changed: boolean }; // lays the draft over the fresh read (§11.2)
}
interface TmDetailsRecord<T> {
  readonly entity: T;                                                       // the record, wire-shaped
  readonly related?: Readonly<Record<string, readonly TmJsonObject[]>>;     // related rows by entity
  readonly extras?: Readonly<Record<string, TmJson>>;                       // extras by name
}
interface TmValidationProblem {                       // a 422 errors[] item (spec 0016 §7.2)
  readonly path: string;                              // in the write's path grammar
  readonly code: string; readonly arguments?: TmJsonObject;
}
declare function tmEntitySource<T>(descriptor: TmEntityDescriptor, id: Signal<TmId | null>): TmDetailsSource<T>;
@Component({ selector: 'tm-details-page' })          // the host over a given source and layout
declare class TmDetailsPage {
  readonly source: InputSignal<TmDetailsSource<unknown>>;
  readonly layout: InputSignal<TmLazyComponent | Type<unknown>>;
  readonly hatch: InputSignal<boolean>;                        // the layout fills the band as a page hatch does (§3.7)
  readonly header: InputSignal<'standard' | 'compact'>;        // §5.4; default 'standard'
  readonly crumb: InputSignal<{ readonly url: string; readonly label?: string } | null>; // the link above the title; null: none
  readonly savedAnnouncement: InputSignal<string | null>;      // said when a create's save lands here, in place of "Saved" (§8.3)
  readonly cancelUrl: InputSignal<string | null>;              // where Cancel goes once it discards an edit; null: view mode
}
```

- **The entity source** is what `tmEntitySource` returns:
  - it reads `{segment}/get` (§3.3) and writes `{segment}/save` (§8.2), its `writeRoute`, through
    `TmApi.write(route, body, { confirmations })` (spec 0024 §10.1);
  - `can.edit` and `can.create` are `TmPermissions.allows(entity, 'save')`, and `can.delete` and
    `can.activate` use `delete` and `activate` (spec 0029 §7);
  - its `draftKey` is `TmDrafts.key(t, entity, id ?? 'new')`;
  - its `saveSecurable` is `[entity, 'Save']`.
- **A source page** (`kind: 'settings'`, spec 0032 §7, §8) has no pager, New, Clone, Delete, entity
  actions or page state, and a crumb only when its `crumb` input gives one. It draws no Actions
  menu and no Active badge, unless it registers actions of its own. Its actions are
  `settings.edit`, `.save`, `.cancel` and `.refresh`.
  Its `can.edit` is false on a `ReadOnly` or `Frozen` tenant (spec 0029 §7), and Edit shows
  §10.1's reason.
- **Rebase.** A `changes` move in edit mode calls `rebase(base)`. A returned copy becomes the base,
  so the save sends its stamp, and also the working copy while the record is clean. A null keeps
  the base, and the move is ignored until the save meets §9.1. Without `rebase`, the move stays
  pending, and the record is read again once it is back in view mode. A move that arrives before
  any record has landed is acted on once one lands.
- **One instance per record.** The body is keyed on the displayed record, `entity + (id ?? 'new')`.
  A step re-keys it when the new record lands, or at once when page state holds it (§13); until
  then the held record stays (§3.2). A key change, such as paging or a create's first save,
  recreates the form, extras and registrations. The header stays.
- **Route host.** Spec 0024 §4.4's route host creates the host after `TmEntities.load()`. On a cold
  entry, it also waits for the launch documents.
- **Operations gate the toolbar, not the route.** A stack without `save` opens with no Edit, New or
  Clone. A user without `Read` sees the `forbidden` state (§3.5).

### 3.2 States

The host's `status` and `mode` together decide what the header and the body show.

| `status` | `mode` | Header | Body |
|---|---|---|---|
| `loading`, no held record | view | crumb; the title (§3.3); toolbar at final geometry, Edit and Actions disabled, without the record actions whose `visible` reads the record (§10.1); pager | the layout with value skeletons (§3.3) |
| `loading` over a held record | view | the held record's title and badges; Edit disabled, except in a quiet refresh (§3.3), and on a step every record action (§10.1); the pager at the routed position | the held record, interactive, under the progress bar (§3.3) |
| `ready` | view | the display name; badges; full toolbar | the layout with values |
| `ready` | edit, create | "Unsaved changes" badge while dirty; Save, Cancel; pager disabled | the layout with controls |
| `error` | view | crumb; the cached title, else the entity label; New and the pager stay | `tm-error-state` (§3.5) |

### 3.3 Loading

Only the record's data waits: everything else renders at its final size before the read returns.

1. **Read.** The host starts the read in its constructor, through one `resource()` keyed by the
   routed record and a refresh generation. It calls `TmApi.read('{segment}/get', { id, include:
   descriptor.extras }, { signal })`, asking for every declared extra. A newer key aborts it, so of
   fast steps only the last lands.
2. **The progress bar.** While a read runs over a held record (Refresh, a step, a stale return), an
   indeterminate `tm-progress-bar` overlays the top edge below the header, above the status strip,
   with spec 0023 §4.4's hold, as on the search page (spec 0030 §3.3). The held record's links, tabs
   and cards stay interactive. The band carries `aria-busy="true"` while any read runs. A quiet
   refresh (`refresh({ quiet: true })`, §4.1) shows neither; a page that follows a job re-reads that
   way (spec 0032 §11). During one Edit stays enabled, and a press starts the edit once the read
   lands, from the fresh record. A press whose read failed, or whose record is gone by then, is
   dropped.
3. **Skeletons.** With no held record, the layout renders its labels with value skeletons, plus
   child-grid placeholders and extra skeletons, all at final geometry (§6.2), and one polite
   "Loading" status.
4. **Title.** The title names the displayed record: the held one until the new one lands. On a
   fresh open it renders at once when `TmDisplayNames.label(entity, id)` knows the record (spec
   0030 §5.2); otherwise a fixed-width skeleton bar holds its place.
5. **Success.** `entity` and `model` take `entities[0]`. `related` and the record feed
   `TmDisplayNames`, `extras` are set, and `status` becomes `ready`. Leaving aborts the read. A
   failed read shows the routed record's error state (§3.5), whatever the kind.

### 3.4 View → edit, instantly

- **Edit** (`details.edit`) sets `base` to `entity()` and `mode` to `edit`. It copies and sends
  nothing (§4.2). Focus moves to the first editable field that is on screen, so Edit leaves the
  user on the tab they chose; with none on screen, the title takes focus. The status says "Editing
  {name}".
- **Cancel** (`details.cancel`), when dirty or while a picked file is still uploading, first asks
  through `TmConfirm.ask`:
  "Discard changes?" / "Your changes to this record will be lost.", with Discard changes (ghost)
  and Keep editing (primary). The host then cancels the edit's uploads, clears server errors (§8.5),
  resets the form to `base` and returns to view mode. It clears the draft and moves focus as §5.4
  says. Cancel refuses while a save runs. The question comes from the dialogs' chunk, which loads as
  an edit starts. If it cannot load, the edit stays (§9).
- **Cancel in create mode** leaves the page instead of returning to view mode: Back, else the
  search page.

### 3.5 Read failures

A failed read replaces the body with an error state; the header stays usable.

- **The error state.** The body renders `tm-error-state` from `TmErrorPresenter.describe(error, {
  kind: 'read', entity })`. Spec 0024 §11 owns its copy and actions.
- **A way out.** On `not-found` and `forbidden`, the page adds a primary link "{Plural}" to the
  search page. New and the pager stay live, so the user can step past a missing record (§12.2).
- **Tenant errors.** `tenant-not-found` and `tenant-unavailable` go to `TmErrorPresenter.present`,
  which leaves the page.

### 3.6 Create and clone

- **New** (`details.create`) is a link to `TmUrls.create(entity)`, so Mod+click opens a new tab. The
  model starts with every child collection `[]` and every non-nullable `bool` `false`, with
  `declaration.defaults?.()` merged over it. The title is the entity's `newLabelKey` (spec 0029
  §2.4).
- **Clone** (`details.clone`) pushes `TmUrls.create(entity, { clone: id })`. The new instance takes
  the source record from its snapshot (§13), else reads it. It then strips the copy in this order:
  1. a structured copy (`structuredClone`);
  2. remove the key and every `server-owned`, `database-owned` and `derived` property by descriptor,
     which drops `modifiedAt`, the audit columns and `isActive`;
  3. set every blob reference to `null`: a blob has one owner (spec 0017 §4.1);
  4. in every child collection, recursively: the same, plus the parent key, and a fresh negative id;
  5. `declaration.clone?.(copy, source)`, both wire-shaped.
- **Kept values.** `write-once` and `unique` values stay; a duplicate `Code` returns as `Unique`.

### 3.7 The `page` hatch

`details: { page, create?, edit?, refresh?, header?, createdUrl? }` (spec 0029 §3) replaces the
layout. The host keeps the header (the compact one under `header: 'compact'`, §5.4), page actions,
drafts, leave guard and page context.

- **`page`** renders as the whole body region, with its own scroll, in view and edit mode. It also
  renders create mode, unless a `create` hatch is given.
- **Inputs.** Both hatches read `injectTmDetails()`. The route's query reaches them by component
  input binding (spec 0024 §9.2); the report studio reads `root` this way (spec 0034 §12.1).
- **`edit: 'page'`** is declared by a hatch whose editor lives on another route, such as the report
  page, whose Edit opens the studio (spec 0034 §2.3). The details route's host then registers no
  `details.edit` action and has no in-place edit mode. Create mode is unchanged, and `can.edit`
  still reaches the page through `injectTmDetails()`. A `tm-details-page` placed on another route
  (§3.1) ignores the flag, so the studio's own page still calls `edit()` (spec 0034 §12.1).
- **`refresh: 'page'`** is declared by a hatch whose Refresh does more than re-read the record,
  such as the report page (spec 0034 §10.2) and the dashboard page (spec 0035 §11.3). The host then
  registers no `details.refresh`. The hatch registers its own refresh action instead:
  - id `<kind>.refresh`, such as `report.refresh` or `dashboard.refresh`;
  - `group: 'primary'`, order 25, icon `refresh-cw`, enabled in view mode;
  - one click calls `refresh()` (§4.1) and the hatch's own work.

  A stale return (§13) and the re-read after an action (§10.4) still re-read through the host
  only, so they never run the hatch's work.
- **Own toolbar buttons** are page actions with `group: 'primary'` (spec 0026 §9.4).
- **`createdUrl`** sends a create's first save to another route, such as the report studio's edit
  route (§8.3).
- **Its own page-context kind.** A hatch may register `dashboard`, `report` or `studio`. The
  registry keeps the host's actions after the hatch's own (spec 0026 §9.2), and
  `TmDetailsContext.actions` lists them.

## 4. `TmDetailsContext`

`injectTmDetails()` is the one contract a layout, a hatch, a panel or a layout test sees. Layouts
need it only for custom logic; the kit reads it for them.

### 4.1 Contract

```ts
declare function injectTmDetails<T = TmJsonObject>(): TmDetailsContext<T>;   // inside the host's injector

interface TmDetailsContext<T> {
  readonly descriptor: TmEntityDescriptor; readonly source: TmDetailsSource<T>;
  readonly id: Signal<TmId | null>;                            // null in create mode
  readonly mode: Signal<'view' | 'edit' | 'create'>;
  readonly status: Signal<'loading' | 'ready' | 'error'>;      // the read's state (§3.2)
  readonly error: Signal<TmApiError | null>;                   // the read's failure
  readonly entity: Signal<T | undefined>;                      // the server copy
  readonly model: Signal<T>;                                   // the working copy; entity() itself in view mode
  readonly form: FieldTree<T>;                                 // Signal Forms over model (§4.2)
  readonly dirty: Signal<boolean>; readonly busy: Signal<boolean>; // busy: a write in flight
  readonly related: TmRelated;                                 // related rows, by entity and id
  readonly extras: Signal<Readonly<Record<string, TmJson>>>;   // by extra name
  readonly can: { readonly edit: Signal<boolean>; readonly create: Signal<boolean>;
                  readonly delete: Signal<boolean>; readonly activate: Signal<boolean> };
  readonly refused: Signal<Readonly<Record<string, string>>>; // the permissions extra's ability → reason for this record; {} without it
  readonly actions: Signal<readonly TmPageAction[]>;           // §10.1's actions, for a hatch's own toolbar
  readonly childTarget: Signal<{ readonly collection: string; readonly id: TmId } | null>; // §14
  edit(options?: { readonly quiet?: boolean }): void;          // quiet: the page's own entry; no announcement, focus stays
  cancel(): Promise<boolean>;                                  // false: the user kept editing
  save(): Promise<boolean>;                                    // true: saved, back in view mode
  refresh(options?: { readonly quiet?: boolean; readonly background?: boolean }): void; // view: re-read; edit: related and extras only; quiet: §3.3
  update(recipe: (model: T) => T, options?: { readonly seed?: boolean }): void; // a programmatic write; edit and create only
  registerField(path: string, field: TmDetailsFieldRef, destroyRef?: DestroyRef): void;
  registerCollection(name: string, collection: TmDetailsCollectionRef, destroyRef?: DestroyRef): void;
}
interface TmRelated { get(entity: string, id: TmId | null | undefined): TmJsonObject | undefined }
interface TmDetailsFieldRef {                                  // path: PascalCase, relative to the record ('Name2')
  readonly labelKey: string; readonly label: Signal<string>; readonly editable: Signal<boolean>;
  readonly secret?: boolean;                                   // kept out of drafts, the page context and the assistant's writes
  focus(): void;                                               // opens its tab, expands its card, focuses the control
  shown?(): boolean;                                           // on screen now, so Edit may focus it (§3.4); absent: true
  message?(code: string): string | null;                       // the field's own wording of a server error, for the field and the summary
}
interface TmDetailsCollectionRef {                             // name: the child collection ('Lines')
  readonly ready: Signal<boolean>;                             // the deferred grid rendered its rows
  readonly visible: Signal<TmVisibleData>;                     // columns and rows as displayed (spec 0026 §9.1)
  readonly pending: Signal<number>; readonly invalid: Signal<number>; // how many cells are looked up, or rejected
  readonly held: Signal<readonly TmDetailsHeldCell[]>;         // those cells, which hold Save (§8.1)
  commitEdit?(): void;                                         // Save calls it: commits the grid's open editor
  reset?(): void;                                              // Cancel calls it: drops held cells and undo history
  reveal(rowId: TmId, options?: { flash?: boolean; column?: string }): boolean; // scrolls; focuses with column
}
interface TmDetailsHeldCell {
  readonly rowId: TmId; readonly column: string;               // column: the member's json name ('amount')
  readonly message: string | null;                             // why the text was rejected; null while it is looked up
}
```

- **A held cell** is one whose grid still holds the user's text: rejected, or being looked up. The
  model has only the column's cleared value there (spec 0004 §10), so saving it would lose the text.

- **`T`** comes from the generated `TmEntityTypes` (spec 0029 §15). Ids are `TmId` (spec 0024
  §10.1): a `number` for an `int` key, a `TmDecimal` for a `bigint` one.
- **`update`** writes through `model`, marks the record dirty and feeds the draft. Calling it in
  view mode is a development error. With `seed`, in create mode, the base takes the result too, so
  a new record's starting values leave it clean.
- **`refresh` in edit mode** keeps the working copy and the base stamp, so a conflict still surfaces
  (§9.1). A failed one keeps the edit, and the status strip says "This record couldn't be
  refreshed. Your changes are kept.", with Try again. A quiet refresh is otherwise a refresh: view
  mode only, aborted by a newer read.
- **`background`** marks a read as background work, which renews no session and stamps no activity.
  A page that follows a job passes it on the follow's polls and on the re-reads its `job.changed`
  events start (spec 0028 §10.5), so an unattended page never keeps its session alive.
- **`can`** covers permissions and the tenant's state only; §10.1 adds the mode checks. `edit`,
  `delete` and `activate` hold when the source's member holds and `refused` does not name their
  ability (`save` for `edit`). `create` is the source's member alone. `refused` is the record's
  entry in the `permissions` extra (spec 0015 §5.3), which every stack with `Details` and a write
  serves, so Edit is disabled on a record the user's `Save` filter does not cover.
- **Registration.** The kit registers every rendered field and child grid. A platform component
  that edits paths itself, such as spec 0032's `tm-setting-field`, registers the same way.

### 4.2 The form

```ts
// inside the host, once per record (§3.1); initial is the create model (§3.6), or {} until the read lands
const model = signal<T>(initial);
const tree = form(model, (p) => {                              // rules: what declaration.validate loaded (§7.2)
  tmDetailsPlatformSchema(p, descriptor, { mode, uploads, errors, child }); rules?.(p); source.schema?.(p);
});
```

- **One form, three modes.** View mode renders `tm-value` from the nodes and binds no control. Edit
  and create mode bind controls to the same nodes.
- **Dirty by reference.** A Signal Forms write copies only the objects along its path. So `base`
  keeps its reference, and an edited record is one where `model() !== base`.
- **Unsaved work that is in no field yet.** In edit and create mode `dirty` is also true while a
  registered collection holds a cell (§4.1), and while a picked file uploads or its failed upload
  waits for Try again. `model()` may then equal `base`.
- **Save waits for the rules.** Save, by any trigger, is not available until the layout and the
  declaration's rules (§7.2) have loaded, nor after they failed to load.

**Example —** Farah clicks Edit on customer 5: `base` and `model()` are the same object, so the
record is clean. She types in `Code`: the write copies the root object, `model() !== base`, and the
"Unsaved changes" badge shows. Cancel resets `model` to `base`, and the record is clean again.

## 5. Page anatomy and the layout language

The page has the search page's two header rows, at the search page's height (84 px for both), and a
body band of cards. The header, the band and the status strip are the platform's; what sits in the
cards is the layout's. A hatch whose page is read more than edited declares the compact header
instead (§5.4).

### 5.1 Row 1: crumb, title, badges

Row 1 is spec 0023 §7.2's `tm-page-header`.

- **Crumb.** `[tmPageBack]` shows the plural label ("Customers"), in the size and weight of the
  search page's title, so it stays put from the list to a record. It links to the search snapshot's
  canonical URL when the page was opened from the list (§12), else to `TmUrls.search(entity)`.
- **Title.** `h1[tmPageTitle]` shows the display name in `tm-display-name` (spec 0029 §5.3),
  ellipsized; in create mode, the new-record label. It is the route's focus target. Its plain text,
  followed by the distribution's `{displayName}`, is also the document title (spec 0024 §4.4).
- **Badges** sit in `[tmPageTitleExtra]`, centred on the row, each in a fixed box, in this order:
  - "Active" or "Inactive" with an icon, on activatable entities;
  - the layout's own, from `<ng-template tmDetailsTitleExtra>`, such as a workflow state chip;
  - "Unsaved changes" (warning, dot and text) while dirty. Its box, hidden while the record is
    clean, ends the row, so it shows no gap and nothing moves when it appears.

### 5.2 Row 2: the toolbar

| Group | View mode | Edit and create mode |
|---|---|---|
| leading | Edit (primary), New, promoted actions and the scope's other `primary` page actions (secondary, by `order`), Actions menu | Save (primary), Cancel |
| trailing | Refresh; the pager "3 / 293" with previous and next (§12) | Refresh hidden; the pager, disabled |

- **Views of page actions.** Every button calls `TmPageActions.invoke(id, {}, 'user')`. It shows
  `running` as its busy state in the click's frame (spec 0026 §9.5). Refresh and the pager resolve
  at once: the pager's position moves on the click, and the progress bar (§3.3) is their feedback.
- **Responsive**, by the header's own width:
  - Save is labelled at every width; Edit and Cancel are labelled from `sm` and are their icons
    alone below it, named by their labels, with no tooltip. Each is one element at every width, so
    the focus Save and Cancel return to Edit survives a change of width;
  - at `xl`, every other button is labelled too;
  - from `lg`, the others are icon-only, with tooltips and names;
  - below `lg`, New, promoted actions and the other primary page actions move into the Actions
    menu's first group;
  - below `sm`, the pager is not drawn, and controls take the 46 px touch height (`lg`, spec 0010
    §B.6).
- **The trailing group** packs toward the inline end (spec 0023 §7.2), so hiding Refresh, its first
  item, moves nothing. A pager that is not shown takes no space, so Refresh ends the row.

### 5.3 Row 3: the body band and the status strip

- **The band** fills the rest of `main` and scrolls on its own with `scrollbar-gutter: stable`. It
  is a `region` labelled by the title ("Loading" until the title is known), styled with
  `--surface-subtle`, a top hairline, 14 px padding (10 px below `sm`) and 10 px between cards. A
  page hatch fills it with no padding.
  - It is the containing block of its content, so what a field hides from sight, such as its error
    region for screen readers, scrolls with the band and never lengthens the document.
  - While it scrolls and holds nothing focusable, as a long read-only record does, it is a tab
    stop, so the keyboard can scroll it, with the focus ring inside its edge.
- **Cards** stack. `width="half"` cards pair up while the column is at least `md` wide.
- **The aside.** When the layout has a `tm-details-aside`, the band gains a sticky column at the
  inline end from `lg` up: 272 px wide (320 px from `xxl`), as tall as the band's visible height,
  with its own scroll. Below `lg` the aside renders as a card after the main cards. In RTL the
  column sits on the left.
- **The status strip** is one row between the header's last row (the toolbar, or the compact
  header's band) and the band, 36 px high (44 px below `sm`), with a bottom shadow. It is drawn only
  while it has a message and takes no room otherwise: a message pushes the band down by the strip's
  height, so it never covers a card or a field.
- **The strip holds one message**, in priority order: the error summary (§8.4), the draft notice
  (§11.2), a deep-link notice (§14.1), the step-up notice. A refresh that failed in edit mode
  (§4.1) shows after the summary and before the notices.
- **The step-up notice** shows in edit and create modes while `TmPermissions.sensitive` (spec 0029
  §7) holds for the source's `saveSecurable`: "Saving asks you to confirm it's you."
- **A notice** is spec 0005 §13's `tm-alert` (`kind="info"`). The strip adds its own icon button
  "Dismiss" after it, since `tm-alert` has none. A notice is never focused.

### 5.4 The compact header

`details.header: 'compact'` (spec 0029 §3) gives a hatch one title row and a band, for pages that
users open to read and set parameters rather than to edit: the report page (spec 0034 §10) and
the dashboard page (spec 0035 §12). The host still owns the `h1` focus target, the document
title, the badges, page actions, drafts, the leave guard and the status strip.

```ts
@Directive({ selector: 'ng-template[tmDetailsHeaderBand]' }) declare class TmDetailsHeaderBand {} // the hatch's band content
@Component({ selector: 'tm-page-action-bar' })            // a view over the page scope's TmPageActions (spec 0026 §9.4)
declare class TmPageActionBar {}
```

- **Row 1:** the crumb, the `h1`, the badges, then `tm-page-action-bar` in `[tmPageHeaderEnd]`. The
  badges are "Inactive" on an inactive record (never "Active"), the hatch's own
  `tmDetailsTitleExtra`, such as spec 0034's "About this report" button, and "Unsaved changes" while
  dirty.
- **No toolbar row and no pager.** The host builds no paging source (§12 does not apply).
- **The band.** The hatch's `<ng-template tmDetailsHeaderBand>` renders in `tm-page-header`'s
  `[tmPageHeaderBand]` (spec 0023 §7.2), which wraps. An empty or absent template draws no band.
- **The action bar** renders the scope's `primary` actions in `order`, then a "More actions" `⋯`
  menu (spec 0010 §C.10) holding the `menu` group in §10.1's group order. Each button is a view of
  its action as in §5.2, labelled from `md` up and icon-only below, with its tooltip and name.
  Below `sm` it keeps the first two primary actions and moves the rest to the top of the menu.
- **Focus after Save or Cancel**, under either header, goes to Edit when it is a button on the page;
  to the More actions trigger, with the menu closed, when Edit is an item of that menu; and to the
  `h1` when neither can take it.
- **The host's actions under the compact header:** Save and Cancel stay primary in edit and create
  modes, and `details.refresh` is primary at order 25, unless the hatch declares `refresh: 'page'`
  (§3.7). Edit comes first in the menu, then New, Clone, Activate or Deactivate, entity actions
  (promoted ones included) and Delete.
- **Reuse.** A page outside the host renders the same `tm-page-header` and `tm-page-action-bar`
  over its own page scope, as spec 0034's coded report page does.

## 6. `TmDetailsKit`

The kit is the layout language. Each element reads the host's context, so a layout passes paths,
never values.

**Extras.** Every extra the descriptor lists is eager: it arrives with every `get` and with every
save or action read-back, through `include`. A panel shows an extra through a structural directive.

```ts
@Directive({ selector: '[tmDetailsExtra]' })              // structural; the input is the extra's name
declare class TmDetailsExtra { readonly tmDetailsExtra: InputSignal<string> }
// template context { $implicit, value }:
//   $implicit — a QueryRowSet extra's rows as objects keyed by column name; any other extra's value
//   value     — the extra's value
```

Three skeleton lines show while the record loads. A missing extra renders nothing, and an
undeclared name is a development error.

**Example —** `<acme-related-documents *tmDetailsExtra="'related-documents'; let rows" [rows]="rows" />`.

### 6.1 `tm-details-card`

```ts
@Component({ selector: 'tm-details-card' })               // on spec 0023's tm-card
declare class TmDetailsCard {
  readonly titleKey: InputSignal<string | undefined>;     // the heading; absent: no header
  readonly id: InputSignal<string | undefined>;           // required when collapsible or scrollable (§13)
  readonly width: InputSignal<'full' | 'half'>;           // default 'full' (§5.3)
  readonly columns: InputSignal<1 | 2 | 'auto'>;          // the field grid; auto: 2 while the card is ≥ sm, else 1
  readonly collapsible: InputSignal<boolean>; readonly collapsed: InputSignal<boolean>; // collapsed: the initial state
  readonly scrollable: InputSignal<number | undefined>; readonly flush: InputSignal<boolean>; // a fixed body size in px; no body padding
}
@Directive({ selector: '[tmDetailsCardSection]' })        // on a child of tm-details-card: renders after the field grid
declare class TmDetailsCardSection {}
```

- **Body grid.** The body is a CSS grid of `columns`, with 10 × 18 px gaps, at most 960 px wide, so
  a wide screen does not stretch a label from its value. The body's padding is the card's own, and
  24 px block and 32 px inline while the card is at least `sm` wide. Each `tm-field` takes one cell,
  or two with `span`. Any other child spans every column.
- **Sections.** A child marked `tmDetailsCardSection` renders after the field grid, outside it and
  outside its view-mode `dl` (§6.2): full width, with no body padding and a hairline above. So one
  card holds a record's fields and, below them, its tabs:
  `<tm-details-card><tm-user-fields /><tm-user-tabs tmDetailsCardSection /></tm-details-card>`
  (spec 0032 §4.1). A `tm-details-tabs` that renders inside a field grid is a development error
  naming the attribute.
- **Remembered state.** Collapsible cards use spec 0023's disclosure. Their state, and a scrollable
  body's scroll, are remembered per record (§13).
- **Kept while collapsed.** The card sets `tm-card`'s `preserveContent` (spec 0023 §7.1): a
  collapsed body stays rendered, `hidden` and `inert`, so its fields stay registered and `focus()`
  can expand it (§4.1). A `tm-child-grid` inside stays a placeholder, since its viewport trigger
  never fires while hidden (§6.4).
- **Error dot.** While the card holds an error (§6.6), it binds `tm-card`'s `invalid`: a 6 px dot
  in a reserved box and ", has errors" in its name, expanded and collapsed.

### 6.2 `tm-field`

```ts
@Component({ selector: 'tm-field' })
declare class TmField {
  readonly path: InputSignal<TmPath<string>>;             // spec 0029 §3's typed path, relative to the record
  readonly labelKey: InputSignal<string | undefined>;     // default: the path's label (spec 0029 §4.3)
  readonly hintKey: InputSignal<string | undefined>;      // help text under the field, both modes
  readonly imageSize: InputSignal<{ readonly width: number; readonly height: number } | undefined>; // an image's box in px; default 90 × 90
  readonly omitValues: InputSignal<readonly string[]>;    // enum values not offered, unless the record already holds one
  readonly helpKey: InputSignal<string | undefined>;      // reserved (spec 0026 §9.8); renders nothing
  readonly span: InputSignal<1 | 2>;                      // default 1, or 2 for a textarea (maxLength absent or > 255)
  readonly readonly: InputSignal<boolean>;                // read-only in edit mode too
  readonly filter: InputSignal<string | null>;            // navigations: the picker's Queryex predicate (spec 0029 §14.1)
  readonly create: InputSignal<boolean>;                  // navigations: offer Create… (default true)
}
@Directive({ selector: 'ng-template[tmFieldEdit]' }) declare class TmFieldEdit {}  // context { $implicit: FieldTree<unknown>, property }
@Directive({ selector: 'ng-template[tmFieldView]' }) declare class TmFieldView {}  // context { $implicit: value, property }
```

The path resolves through `TmEntities.resolve(root, path)` (spec 0029 §4.3); its end kind decides
the rendering:

| End kind | View mode | Edit and create mode |
|---|---|---|
| `value` (a scalar or one slot, `Name2`) | `tm-value` (spec 0029 §12): formatted, "–" for null; an enum as text, or as a badge when the declaration's `badges` lists its path | `tm-value-editor` in a `tm-form-field`, bound to the node |
| `text` (a group anchor, `Name`) | one cell per admitted slot, `Name1` to `Name3`, labelled "Name (E)", "Name (ع)" | one control per slot |
| `navigation` (`Currency`) | the display name in `tm-display-name`, a link when `allows(target, 'details')`; with an avatar column, `tm-avatar` and the name; the avatar's `colorKey` is the record key (spec 0029 §12.2) | `tm-entity-field` (spec 0029 §14) on the foreign key (`currencyId`), with `filter` and `create` |
| `image` (`Image`) | `tm-image`, 90 × 90 or `imageSize`, showing the image itself, not its thumbnail; with no image, the same box with the image glyph, labelled "No picture" | `tm-image` in edit mode, over the same image: pick, crop, upload, replace, remove (§6.3) |
| `file` (`File`) | the file name as a download link, and its size | `button[tmFilePicker]` and the file chip with remove (§6.3) |
| a path through navigations (`Customer.Code`) | the related projection's value (`TmRelated`) | read-only |

- **Read-only fields.** A field is read-only in edit mode when its ownership says so (spec 0029
  §12.2), when it sets `readonly`, or when its path is dotted. It shows the value with a 12 px lock
  and the accessible text "Read only", with no control and no tab stop.
- **Unadmitted slots.** A slot the tenant's shape does not admit renders nothing: `Name3` on a
  two-language tenant.
- **Direction and alignment.** Text takes the page's direction in both modes, a slot's included, so
  a value reads the same in view and edit. A number starts at the field's start edge in both modes;
  grids keep numbers at the end edge, so their columns line up.
- **Custom controls.** A plain `input` or `textarea` in a `tmFieldEdit` template draws the app's
  field box with the class `tm-input--boxed`.
- **Equal geometry in both modes.** A view-mode value box takes the resolved control size's height
  (spec 0010 §B.6: 30 px, 46 px below `sm`) and the same label row, so switching modes moves
  nothing.
- **Semantics.** In view mode, the card's grid is a `dl[tmDescriptionList]` (spec 0023 §7.1), and
  each field a `div` with `dt` and `dd`. In edit mode, `tm-form-field` labels the control and shows
  the hint and the focus-only error popover (spec 0002 §5). A hint sits 2 px under its field's box
  in both modes.
- **Assisted fields.** While `TmFormContext.assisted()` holds the path (§16), a 12 px `sparkles`
  glyph titled "Filled in by the assistant" follows the label.
- **Registration.** A rendered field registers its path (§4.1); a group anchor registers each
  admitted slot. `TmFieldGroup`, a host directive with `display: contents`, forwards the
  registration, so a component of fields (spec 0032's `tm-gl-center-fields`) joins the card's grid.
- **Two states only.** While `status` is `loading` with no held record, `tm-field` draws a skeleton
  in its own value box and instantiates neither `tmFieldView` nor `tmFieldEdit`, so a custom
  control only ever sees view and edit. Layout code that reads `entity()` or `model()` directly
  tolerates `undefined` and `{}` (§4.2).

**Example —** a custom control that keeps the cell, its label and its errors:

```html
<tm-field path="Color">
  <ng-template tmFieldEdit let-field><acme-color-picker [formField]="field" /></ng-template>
  <ng-template tmFieldView let-value><acme-color-swatch [value]="value" /></ng-template>
</tm-field>
```

### 6.3 Images and files

`tm-value-editor` checks, uploads and stages files (spec 0029 §12.1, §16) through `TmApi.upload`
(spec 0024 §10.1). The host provides `TmUploads` and owns what happens around the save. Downloads
use `TmUrls.blob(kind, id, { download: true })`.

1. **Pick.** A wrong type or size fails at once as a field error ("This file is too large. The limit
   is {max}."). `cover-square` images are cropped first.
2. **Upload** starts at once, with a progress ring. An image's ring lies over the image, in the
   corner across from its buttons, so nothing under the field moves. While the path is in
   `TmUploads.running`, the field is `pending` (§7.1) and Save waits. Replacing or removing the file
   aborts the upload.
3. **Staged.** The staged blob's id becomes the value (`imageId`). The preview loads through
   `TmUrls.blob(kind, id)`, since spec 0017 §5.1 serves a staged blob to its uploader. The draft
   keeps the blob descriptor, so the preview survives a reload.
4. **Save** attaches the blob (spec 0017 §4.1). `Blob.NotAttachable` lands on the field ("This file
   expired. Choose it again."). Clearing a value sends `null`, which releases the old blob.
5. **Upload errors.** A file the server or the policy rejects (`blob-rejected`) shows its reason on
   the field through `TmServerText`. An upload that failed in a way a retry may mend, such as a 5xx
   or a lost connection, shows "Upload failed" with Try again. An image whose replacement fails
   keeps its previous value. A failed upload holds Save (§8.1).

### 6.4 Child grids: `tm-child-grid`

```ts
@Component({ selector: 'tm-child-grid' })
declare class TmChildGrid {
  readonly collection: InputSignal<string>;                 // 'Lines' (spec 0029's TmChildMetadata.name)
  readonly columns: InputSignal<readonly TmColumnInput<string>[]>; // keys relative to the child entity (spec 0029 §6.1)
  readonly totals: InputSignal<readonly string[]>;          // numeric columns summed in a list under the grid
  readonly defaults: InputSignal<(() => TmJsonObject) | undefined>; // a new row's values
  readonly readonly: InputSignal<boolean>;                  // never editable
  readonly maxRows: InputSignal<number>;                    // the height cap, default 12
}
```

- **One grid in every mode.** One `tm-grid` binds to `form.<collection>` with spec 0004's editable
  binding and is `readonly` in view mode, so a mode switch changes rule colours only. Columns come
  from `tmGridColumnFor(column)` in view mode (spec 0029 §12.1), and from
  `tmEditableGridColumnFor(column)` in edit mode, which `/entity-editing` carries and the grid loads
  as edit mode starts (spec 0029 §14.5).
- **Per-record memory.** `gridId` is `details:<entity>:<collection>` (in a picker modal,
  `picker.details:…`, §15) and `contentKey` is the record id, so scroll and column widths are kept
  per record.
- **New rows** come from the placeholder row as `{ id: −n, ...defaults() }`, where `n` is a per-page
  counter. The server inserts them (§8.2). Rows delete with spec 0004's commands.
- **Height** is set when the record loads and at each mode change, and is fixed in between. It fits
  the rows plus the placeholder (at least 4 rows, at most `maxRows`), plus the header. Beyond that,
  the grid scrolls inside. A user's role memberships fit at least 6 rows (spec 0032 §4.1).
- **In a tab,** the grid fills the panel edge to edge, with no gap above it, no radius and no
  doubled border.
- **Totals** sum the `TmDecimal` values exactly with `TmDecimals.add` (spec 0024 §10.1), and stay
  live in edit mode. They render as a list under the grid, outside its fixed-height frame.
- **Loading.** The grid renders inside `@defer (on viewport; prefetch on idle)`. A placeholder of
  the same geometry stands in, also while the record loads. The grid registers once its rows render;
  its collection name joins the enclosing card and tab at creation, before its rows (§6.6).
- **Links.** View-mode navigation cells are links; Enter follows one (spec 0004's readonly Enter).

### 6.5 Child files: `tm-child-files`

```ts
@Component({ selector: 'tm-child-files' })
declare class TmChildFiles {
  readonly collection: InputSignal<string>;               // 'Attachments'
  readonly file: InputSignal<string>;                     // the child's file navigation, 'File'
  readonly caption: InputSignal<string | undefined>;      // a text path
}
```

- **View mode:** a `list` of file chips. Each chip is a download link that previews on click, and
  shows a thumbnail or a type icon, the name and the size.
- **Edit mode:** a `tm-dropzone` "Add files" (multiple) sits above the list.
  - Each file adds a row `{ id: −n, fileId: null }` at once, with a progress ring. The row's
    `fileId` is set when the file is staged (§6.3).
  - A file the server or the policy rejects leaves the model, and its reason shows by its name. One
    whose upload failed in a way a retry may mend keeps its row with Try again, and holds Save
    until it is retried or removed (§8.1).
  - Each row has a remove button, and `caption` edits inline. Links and remove buttons are tab stops.

### 6.6 Tabs: `tm-details-tabs`

```ts
@Component({ selector: 'tm-details-tabs' })               // renders spec 0005's tm-tab-group
declare class TmDetailsTabs {
  readonly id: InputSignal<string>;                       // default 'main'; unique per layout (development error)
  readonly selected: ModelSignal<string | undefined>;     // the selected tab's id; default the first
}
@Component({ selector: 'tm-details-tab' })
declare class TmDetailsTab {
  readonly id: InputSignal<string>;
  readonly labelKey: InputSignal<string | undefined>;     // default: the collection's label
  readonly collection: InputSignal<string | undefined>;   // the child collection the tab shows
}
@Directive({ selector: 'ng-template[tmDetailsTabContent]' }) declare class TmDetailsTabContent {}
```

- **Rendering.** The tabs render as `tm-tab-group` with `preserveContent` on every tab. A tab
  renders on its first visit and then stays, hidden and `inert` while unselected, in every mode. A
  tab never visited renders only after a failed save that leaves an error on an unregistered path
  (§8.4).
- **`collection`** gives the tab its default label, a count (`tm-counter` in its `subtle` tone, live
  in edit mode), its error dot and its deep-link target (§14). The tab needs it because its grid
  does not exist until the tab opens.
- **`selected`** lets a page drive the tab. The selection per `tm-details-tabs` id is remembered
  (§13), drafted (§11.1) and published as `state.tab` (§16).
- **Holding an error.** A tab or a card holds an error when a field registered beneath it (through
  DI, the path `TmFieldGroup` forwards) or a collection it names (a tab's `collection`, a child
  grid's name) has one. A tab holding an error shows a 6 px dot after its label, outside the label's
  box, so the label's padding never changes, and adds ", has errors" to its name, selected or not; a
  card shows its own (§6.1).

**Example —** Acme's invoice lines and attachments:

```html
<tm-details-card flush>
  <tm-details-tabs>
    <tm-details-tab id="lines" collection="Lines"><ng-template tmDetailsTabContent>
      <tm-child-grid collection="Lines" [columns]="['Center', 'Description', 'Amount']" [totals]="['Amount']" />
    </ng-template></tm-details-tab>
    <tm-details-tab id="attachments" collection="Attachments"><ng-template tmDetailsTabContent>
      <tm-child-files collection="Attachments" file="File" />
    </ng-template></tm-details-tab>
  </tm-details-tabs>
</tm-details-card>
```

### 6.7 The aside: `tm-details-aside`

```ts
@Component({ selector: 'tm-details-aside' })              // its content renders in the host's aside column
declare class TmDetailsAside { readonly titleKey: InputSignal<string | undefined> }
```

The host renders the element's content in the aside column (§5.3), with the layout's injector. The
column is a `complementary` region whose scroll is remembered (§13). A second aside is a development
error.

### 6.8 `tm-details-audit`

`<tm-details-audit />`, one line in the layout, renders the collapsed "Audit info" card. It shows
Created by (a link), Created at, Modified by and Modified at, with instants in the display zone and
spec 0029 §12.2's zone label. A user the server does not name (spec 0015 §5.3) shows by id, "#7", with
no link. The record's own read names a user the caller's filter on users admits, and lists the others in
`unnamedUsers`, so the page sends no read of users for the card. It renders nothing on entities without audit columns, and nothing in
create mode, before the record has them.

## 7. Validation

The client checks what the metadata knows, plus the distribution's schema. The server stays the
authority for the rest: uniqueness, references and business rules.

### 7.1 The platform schema

`tmDetailsPlatformSchema(p, descriptor)` applies these rules to every editable property, and to
every child entity through `applyEach`:

| Rule | When | Signal Forms |
|---|---|---|
| required | not nullable, not `bool` (a `false` counts as empty), not slot 2 or 3 of a group, not `defaulted` (spec 0029 §2.2: the server fills it) | `required(p.x)` |
| maximum length | `maxLength` set | `maxLength(p.x, n)` |
| digits | `precision` set: at most `precision − scale` integer digits (`tmNumber` caps decimals) | `validate(p.x, …)`, kind `precision` |
| read-only | `server-owned`, `derived`, `database-owned`; `write-once` outside create mode | `readonly(p.x, { when })` |
| upload pending | the path is in `TmUploads.running` (§6.3) | an async validator, pending until the upload settles |
| server and source errors | §8.5; §8.1 step 3 | one tree validator over `p` |

Messages come from spec 0002's `tmResolveFieldErrors` and show in the focus-only error popover. An
error shows once its field is touched or dirty. Save marks every interactive field touched,
including those a failed save instantiates (§8.4).

### 7.2 The distribution's schema

`validate` (spec 0029 §3) loads a `TmEntityRules`, a Signal Forms schema function over the
wire-shaped record. The host loads it with the layout and applies it after the platform schema, so
it adds rules and never weakens one. A load that fails, or resolves without rules, shows the page's
error state with Try again, which loads the rules and the layout again: the form never renders as if
missing rules had passed. A lost module shows the offline copy of spec 0024 §4.4. Any other failure
says that something went wrong, and is reported.

**Example —** a corporate customer needs a credit limit. The declaration holds
`validate: () => import('./customer-rules')`:

```ts
// customers/customer-rules.ts
const rules: TmEntityRules<AcmeCustomer> = (p) =>
  required(p.creditLimit, { when: ({ valueOf }) => valueOf(p.customerType) === 'Corporate' });
export default rules;
```

## 8. The save flow

Save checks the form on the client, then runs one blocking write and answers every outcome.

### 8.1 Steps

```mermaid
sequenceDiagram
  User->>Host: Save (button, Mod+S, details.save)
  Host->>Host: clear errors, commit the open editor, wait for uploads, check cells, source checks, submit
  alt client errors
    Host-->>User: error summary, focused
  else valid
    Host->>Overlay: run(write): app inert, guard refuses, beforeunload armed
    Overlay->>Source: write({ model, base, concurrency: Check, confirmations: [] })
    Source-->>Host: 200 or TmApiError
    opt 409 confirmation-required
      Host->>User: the confirmation dialog (§9.3)
      User->>Host: Continue: write again with the confirmed keys
    end
    Host-->>User: view mode, or summary and field errors, or a dialog
  end
```

1. **Trigger:** the Save button, `Mod+S` or `details.save`. A second invoke while one runs is
   refused. The host clears its server errors, and each registered collection commits its open
   editor, so a shortcut saves the text the user sees. In edit mode, Save on a record that is then
   clean (§4.2) returns to view mode and sends nothing, as Cancel does; create mode always writes.
2. **Uploads.** While `TmUploads.running` is not empty, the overlay reads "Finishing uploads…". If
   any upload has failed, nothing is written: the working copy stays, and the error summary points
   at each failed file, which shows its reason or Try again (§6.3, §6.5).
3. **Validation.** The host checks in this order. Any error opens the summary (§8.4), and nothing is
   sent:
   - *Cells.* Save refuses while any registered child collection holds a cell (§4.1). The summary
     names each such cell and reveals it. The host enforces this on every path to a save, from the
     cells each collection registers.
   - *The source.* It awaits `source.validate?.(model())`, under the overlay when the answer is a
     promise, and records each problem the way §8.5 records a server error. It is skipped while a
     cell is held, since it would judge the cleared value.
   - *The form.* It submits the Signal Forms tree, which validates unrendered nodes too, so a client
     error can sit on a field no tab rendered.
   - *The cells again*, since one may have changed while a check answered. A cell's own problem
     replaces what the form says of its cleared value.
4. **Payload.** The host applies `declaration.beforeSave?.(…)` to a copy, which changes values only
   (spec 0029 §3), and builds the body (§8.2). A cell held after that hook refuses the save too. It
   flushes the draft, marked with `savingAt` (§11.1).
5. **Write.** The host runs `TmBusyOverlay.run(source.write(…), { label })`, with the label now
   "Saving…". The Save button's `running` spinner is the click's feedback. The page turns inert at
   once, and the scrim follows only after 200 ms (spec 0023 §5.4). Meanwhile `busy` holds the
   navigation lock (§8.7). A write is never aborted. A 422's errors are recorded on their fields
   (§8.5).

### 8.2 The body

**Example —** Acme's sales invoice, edited (spec 0018 §1.4):

```json
POST /17/api/web/sales-invoices/save
{ "entities": [ { "id": 1284, "serialNumber": 1284, "postingDate": "2026-10-20", "customerId": 77,
                  "isClosed": false, "modifiedAt": "2026-10-19T08:14:02.1234567+00:00",
                  "lines": [ { "id": 5501, "centerId": 12, "description": "Steel pipes", "amount": "1032.0000" },
                             { "id": -1, "centerId": 14, "description": "Delivery", "amount": "800" } ],
                  "attachments": [ { "id": 801, "fileId": 9921 }, { "id": -2, "fileId": 10433 } ] } ],
  "returnEntities": true, "include": ["permissions", "related-documents"], "concurrency": "Check" }
```

- **The working copy as is.** Server-owned members travel back and the server ignores them (spec
  0016 §3.1). Decimals are strings: a read value goes back as read, and a typed one as its
  editor's text (`"800"`).
- **The stamp.** `modifiedAt` is the base's raw string. Create mode sends no `id` and no
  `modifiedAt`.
- **Children** are the full arrays the read returned, as edited. New rows carry negative ids, which
  the server inserts; deleted rows are absent (spec 0016 §3.7). A loaded collection is never sent as
  `null`.
- **`include`** lists every extra. **`concurrency`** is `Check`, and `Override` only after the user
  chose Overwrite (§9.1). Confirmed keys travel in `Tellma-Confirm` (§9.3), never in the body.

### 8.3 Success (200)

1. **Adopt.** `entity` takes `entities[0]`, the committed read-back, with its extras and related
   rows. The form resets to `entity`, `mode` becomes `view`, and the draft clears.
2. **Create mode.** The host navigates with `replaceUrl`, so Back skips `/new`, to
   `details.createdUrl(entity, urls)` when the declaration has one (spec 0029 §3), else to
   `TmUrls.details(entity, id)`. On its own route the body re-keys on the new id with the saved
   copy and sends no request. On another route the host first remembers its snapshot (§13) under
   the target route's page-state key, so the target renders the saved record with no request.
3. **Lists.** `TmPageState.markStale({ tenantId, entity })` (spec 0025 §10) makes remembered lists
   refetch on return.
4. **Feedback.** The polite status region says "Saved", and focus goes to Edit, or to §5.4's
   fallback; a create's landing does the same. A page that a create lands on may give its own text
   through `savedAnnouncement` (§3.1), such as the report studio's "Report saved.", which replaces
   "Saved" for that one save, so only one announcement is made. There is no toast: the page itself
   shows the outcome.

### 8.4 The error summary (422 and client errors)

The summary lists every problem that blocks a save, in the status strip (§5.3). It is spec 0005's
`tm-alert` (`kind="error"`).

- **Collapsed**, it is one row: the heading "Fix {count, plural, one {# problem} other {# problems}}
  to save" and a Show problems button (`aria-expanded`).
- **Expanded**, its list drops down over the band, whose cards do not move. It is at most half the
  band's height and scrolls inside.
- **Unvisited tabs first.** When a failed Save, client or server, leaves an error on an
  unregistered path, the host first calls `TmTabGroup.instantiate()` on every `tm-details-tabs`
  (spec 0010 §D.13). After that render (`afterNextRender`) it marks the newly registered fields
  touched, so their errors show and their tabs' dots appear, and only then opens the summary.
- **Opening and closing.** A failed Save opens it expanded and focuses the heading
  (`tabindex="-1"`). Escape, Tab past its end, or activating an item collapses it.
- **Items** number at most 10, then "and {n} more":

| Error | Item | Activating it |
|---|---|---|
| a registered field | button "{label}: {message}" | the field's `focus()`: its tab opens, its card expands, its control takes focus |
| a child-row cell | button "{collection} · row {n} · {column}: {message}" | opens the tab naming the collection, waits for the grid, then `reveal(rowId, { column })` |
| a field no layout renders, or the root | plain text "{label}: {message}" | — |

- **Stable while typing.** An item never leaves while the user edits: once its error clears, it
  shows a check and "Fixed" in its box. The next Save replaces the summary; success or Cancel
  removes it.

### 8.5 Mapping server errors to fields

Each 422 error lands on the field it names, through one tree validator the host holds.

1. **Split** each `errors[].path` into `name` and `[digits]` segments, by spec 0016 §7.3's grammar:
   `entities[0].lines[1].amount` → `entities`, 0, `lines`, 1, `amount`. The leading `entities[0]`
   is the record; anything else (`body`) is a root error. A source may map paths itself (§3.1).
2. **Walk** the `FieldTree` by json names; each child collection's descriptor gives the next step's
   entity. A segment that does not resolve stops the walk: the error attaches to the deepest node
   reached and lists as not rendered. Registered paths are the PascalCase property names.
3. **Record** the node's value at the save, before `beforeSave`. The tree validator reports the
   error only while the value is that one, so editing the field clears it and undoing brings it
   back. The overlay blocks edits during the write, and `beforeSave` keeps every collection's length
   and order (spec 0029 §3), so indices into the payload match the model's.
4. **Message.** The text is the field's own `message(code)` when it gives one (§4.1), else
   `TmServerText.error(item, entity)` (spec 0024 §7.5), for the path's own entity. All server errors
   clear on the next Save, on Cancel and on success.

**Example —** `{ "path": "entities[0].lines[1].amount", "code": "Range", "arguments": { "property":
"Amount", "min": 0 } }` lands on row 2's Amount cell as "Lines · row 2 · Amount: Must be at least 0."

### 8.6 Other outcomes

The user stays in edit mode after every outcome below, unless they choose Reload in the concurrency
dialog.

| Response (`kind`, `code`) | Handling |
|---|---|
| 409 `conflict` (`concurrency-conflict`) | the concurrency dialog (§9.1) |
| 409 `confirmation` (`confirmation-required`) | the confirmation dialog (§9.3); Cancel keeps edit mode and sends nothing more |
| 404 `not-found` on an update | the deletion dialog (§9.2) |
| `bad-request`, `limit`, `forbidden`, `read-only` | `TmErrorPresenter.present(e, { kind: 'save', entity })`: the 400 dialog |
| `step-up` | spec 0024 §8.3's dialog. After sign-in, edit mode returns from the draft (§11.2) and the user saves again |
| `client-outdated` | spec 0024 §5.6's write dialog; its Reload keeps the draft |
| `offline` (`not-sent`) | `present`: nothing was sent |
| the outcome is unknown: the answer was lost or unreadable, or the server could not tell whether it committed | `present`: "We couldn't confirm whether your changes were saved. Check the record before trying to save again.", with Close alone. In create mode it points to the entity's list instead of the record. The working copy stays; a save that did commit meets its own stamp (§9.1) |
| `unavailable`, `server` | `present`. It offers Try again, which re-runs `save()`, only when the server proves that nothing committed; otherwise the row above applies |
| 422 `validation` with `blob-rejected` items | field errors on the blob field (§6.3) |

### 8.7 The navigation lock

While a write is in flight, nothing can leave the page.

- **Overlay and router.** `TmBusyOverlay` makes the app `inert`. The leave guard (§11.3) refuses
  while `busy`, and a refused Back keeps the history index (spec 0024 §9.2).
- **Browser.** A `beforeunload` listener lives only while the write is in flight. The Save click gave
  it sticky activation. It is not a dirty-form prompt (§11.4).

## 9. Concurrency, deletion and confirmation dialogs

When a save meets a newer stamp or a deleted record, or the server asks the user to confirm a
warning, the page asks the user what to do. The concurrency and deletion dialogs use
`TmConfirm.ask`: an `alertdialog` with focus on the primary choice. Any editor page may reuse them:

```ts
// @tellma/core/details
declare class TmDetailsDialogs {                                           // root service
  conflict(conflict: TmConflictInfo | null): Promise<'reload' | 'overwrite' | null>; // §9.1; null: dismissed
  deleted(): Promise<'discard' | null>;                                    // §9.2; null: keep editing
  leave(): Promise<'discard' | 'stay'>;                                    // §11.3; Escape: 'stay'
}
interface TmConflictInfo {                                                 // spec 0016 §7.4
  readonly modifiedById?: number; readonly modifiedByName?: string; readonly modifiedAt?: string;
}
```

**When the dialogs' chunk did not load,** the edit stays and the page says why. This covers these
dialogs, Cancel's question (§3.4) and the leave guard's (§11.3).

- **It loads again under another address,** in the same press and in each later one, because a browser
  keeps a module that failed as failed for the life of its document. So a brief loss needs no reload.
- **Offline,** `TmErrorPresenter` says so.
- **Still lost online,** as after a deployment removed the file, only a reload helps, and spec 0024
  §4.4's toast for a press says so. The user saves first, since a reload could lose the edit.

### 9.1 The concurrency dialog (409 `concurrency-conflict`)

The title is always "This record changed while you were editing". The message and choices depend on
who saved:

| Who saved | Message | Choices |
|---|---|---|
| another user | "{name} saved a newer version {relative time}. Reload to take theirs, or overwrite with yours." | Overwrite (ghost), Reload theirs (primary) |
| this user, elsewhere: the *self* case (`modifiedById` is the current user) | "You saved this record in another tab or window {relative time}. Reload that version, or overwrite it with this one." | Overwrite, Reload saved version |
| no author known | "Reload to take the saved version, or overwrite it with yours." | Overwrite, Reload |

- **Data.** `errorDetails.conflicts[0]` gives `modifiedByName` (in the request's language),
  `modifiedById` and `modifiedAt`. `modifiedAt` is parsed only for `tm-relative-time`. A settings
  conflict carries no author.
- **Reload** re-reads under the overlay and adopts the record. It resets the form, returns to view
  mode and clears the draft. The overlay shows at once, since the dialog has closed (§10.1).
- **Overwrite** resends the same body with `"concurrency": "Override"` and the keys confirmed so
  far (§9.3), under the same immediate overlay. Its outcomes follow §8, and a 404 opens the
  deletion dialog (§9.2).
- **Dismiss** keeps edit mode; the next Save sends `Check` again.
- **Every origin** sees this dialog: an assistant-invoked save leaves the choice to the human.

### 9.2 The deletion dialog (404 on save)

The dialog reads "This record was deleted" / "Someone deleted it while you were editing, so your
changes can't be saved." Its one choice, Discard changes (primary), clears the draft, forgets the
snapshot and replaces the URL with the search page's. Escape keeps edit mode, so the user can copy
values out.

### 9.3 The confirmation dialog (409 `confirmation-required`)

A warning (spec 0015 §7.5) is not an error: the server asks the user to confirm a risky but valid
write, by key, and the client resends with the keys. Saves, deletes, activation and entity actions
all run through one loop, so the search page's bulk actions share it (spec 0030 §12.3).

```ts
// @tellma/core/entity — root service; the dialog loads on first use
declare class TmConfirmations {
  run<T>(send: (attempt: { readonly confirmations: readonly string[]; readonly skip: readonly TmId[] }) => Promise<T>,
         context: { readonly entity?: string; readonly ids?: readonly TmId[];   // ids: the rows a bulk run targets
                    readonly confirmations?: readonly string[] }): Promise<T | null>; // confirmations: keys already confirmed; null: declined
}
```

- **The loop.** `run` sends; on a `confirmation` error (spec 0024 §10.6) it opens the dialog,
  adds the confirmed keys, which `TmApi.write` sends as `Tellma-Confirm` (spec 0016 §6.1), and
  sends again. A fifth 409 in one run fails as `server`. Keys live for one run only, so the next
  Save asks again.
- **The dialog** is a `TmConfirm` `alertdialog` titled "Confirm to continue", focused on Cancel.
  One 409 lists every pending warning (spec 0016 §7.4), and the dialog shows each one's message
  through `TmServerText` (spec 0024 §7.5), then up to 5 of its rows by `TmDisplayNames.label` and
  "and {n} more". Its choices are Cancel and Continue (primary).
- **Bulk subsets.** When `ids` holds more rows than the warnings name, a third choice "Continue
  without these {n}" resends the other rows with no new key, through `skip`.
- **Beside concurrency.** The host holds one Save click's concurrency mode and keys apart: a
  conflict's Overwrite resends with `Override` and the keys confirmed so far, and a warning after
  it adds its key and keeps `Override`. Reload discards both.
- **Declined.** Cancel resolves `null`. The save keeps edit mode and its draft; an action resolves
  `{ kind: 'declined' }` (§10.4) and changes nothing.
- **Every origin** sees the dialog, as in §9.1: an assistant-invoked write leaves the choice to the
  human.

## 10. Actions: the Actions menu, delete, activate, custom actions

Every command on the page is a page action (spec 0026 §9.4); the toolbar and the Actions menu are
views of them. This section lists them and decides delete, activation and entity actions.

### 10.1 The page actions

| Id | Group (view mode) | Enabled when | Destructive | Shortcut |
|---|---|---|---|---|
| `details.edit` | primary | view, `ready`, `can.edit`; never registered with `edit: 'page'` (§3.7) | no | `F2` |
| `details.create` | primary | `can.create`, also in the error state | no | — |
| `details.save`, `details.cancel` | primary (edit, create) | edit or create; Save not while busy | no | `Mod+S` (Save) |
| `details.refresh` | primary (icon) | view; never registered with `refresh: 'page'` (§3.7) | no | — |
| `details.previous`, `details.next` | primary, rendered by the pager | view, a neighbour exists (§12) | no | `Alt+PageUp`, `Alt+PageDown` |
| `details.clone` | menu | view, the routed record shown, `can.create` | no | — |
| `details.activate`, `details.deactivate` | menu, one by `isActive` | view, the routed record shown, `can.activate` | no | — |
| `details.delete`, `details.delete-with-descendants` | menu, last group; the second on trees | view, the routed record shown, `can.delete` | yes | — |
| `<schema>.<entity-kebab>.<action>`, `/` as `.` (spec 0026 §9.3) | menu; primary with `button: true` | view, the routed record shown, `allows(entity, 'action:<name>')`, `refused` lacks `action:<name>`, `visible` | per metadata | — |

- **The routed record shown** means `ready`, or a read over that same record (a refresh, a stale
  return). On a step the held record is another one, so these actions and Edit stay disabled
  until the new record lands; New and the pager stay live.
- **Disabled with a reason.** An action that `can` refuses registers with `disabledReason` (spec
  0026 §9.4), rendered through `tmButton` (spec 0010 §D.12), or as a disabled menu item with its
  reason, the first that applies:
  - the tenant's state or a missing securable: `TmPermissions.disabledReason(entity, operation)`
    (spec 0029 §7), which puts the state first ("Acme is read-only."). A source page fills the
    same strings itself: the state's, else `tm.entity.permissionNeeded` with `TmPermissions.label`
    of its `editSecurable`;
  - a refusal by the `permissions` extra (§4.1): `outside-filter` reads `tm.details.outsideFilter`,
    "Your “{permission}” permission doesn't cover this record.", with `TmPermissions.label` of the
    ability's securable; any other reason is a resource key read through `TmServerText` (spec 0024
    §7.5), such as `Schedules.BuiltInImmutable` (spec 0020 §7.8).

  New's link renders as a button while it has a reason. Transient causes (loading, busy, a step)
  disable natively, with no reason, and an operation the stack lacks registers no action (§3.1).
- **Menu groups**, in order (spec 0010 §C.10): the page (New, promoted and other primary page
  actions, below `lg`); the record (Clone, and Activate or Deactivate); entity actions (declaration
  order, then metadata order); delete.
- **In edit and create modes**, every action other than Save and Cancel answers `refused: disabled`.
- **Shortcuts** are spec 0027 §4.3's admitted page keys, so a grid that handles `F2` wins. `Mod+S`
  acts in edit and create modes only, and prevents the browser's save dialog.
- **`visible(entity, { userId })`** (spec 0029 §3) hides an action, built-in `activate` included. An
  action with a `visible` registers only once the record has landed; until then the page shows only
  the actions without one, disabled, so nothing is offered that the record then takes away.
- **The overlay's start** (spec 0023 §5.4) depends on whether the trigger is still on screen
  during the write:
  - *On screen.* The trigger shows its busy state in the click's frame, and the scrim follows
    after 200 ms. A toolbar button shows `running`; the action button of a dialog that stays open
    shows `pending`.
  - *Closed.* The command passes `immediate: true`. This covers a menu item, a confirmation and
    the conflict dialog.

### 10.2 Delete

1. **Confirm.** The dispatcher asks (spec 0026 §9.5): "Delete this record?" / "{name} will be
   deleted. This can't be undone.", with Cancel and Delete (danger). For descendants it asks "Delete
   {name} and everything under it?" / "This can't be undone.", with Cancel and "Delete with
   descendants" (danger).
2. **Write.** `TmApi.write('{segment}/delete' | 'delete-with-descendants', { ids: [id] })` under the
   overlay "Deleting…", through `TmConfirmations.run` (§9.3). The overlay shows at once, since the
   confirmation has closed (§10.1).
3. **Success.** The host calls `markStale`, forgets the snapshot and replaces the URL with the
   crumb's target. It announces "{Entity} deleted." politely, with no toast: the list shows the
   row gone (spec 0028 §8.1).
4. **Failure.** A 404 shows the not-found state. Anything else, `Fk.InUse` included, goes to
   `present(e, { kind: 'action', entity })`.

### 10.3 Activate and deactivate

Activate and deactivate run with no confirmation of their own, under the overlay and through
`TmConfirmations.run` (§9.3):
`TmApi.write('{segment}/activate' | 'deactivate', { ids: [id], returnEntities: true, include })`.
The overlay shows at once, since their menu has closed (§10.1). The result replaces the server
copy, then the host calls `markStale`.

### 10.4 Entity actions and their dialogs

`TmEntityActions` builds requests from metadata, so this page and spec 0030 §12.3's bulk actions run
actions alike. An action with arguments opens a dialog generated from their schema. A declared
`dialog` replaces the generated one.

```ts
// @tellma/core/entity — shared by /details and /search
declare class TmEntityActions {
  offered(entity: string, options?: { record?: TmJsonObject; bulk?: boolean }): readonly TmEntityActionDescriptor[]; // bulk: over a selection
  confirmation(entity: string, action: string, n: number): TmActionConfirmation; // what a destructive action asks
  run(entity: string, action: string, ids: readonly TmId[], options?: TmEntityActionOptions): Promise<TmEntityActionOutcome>;
  dialog(entity: string, action: string, ids: readonly TmId[], options?: TmEntityActionOptions): Promise<TmEntityActionOutcome | null>; // null: dismissed
}
interface TmEntityActionOptions {
  readonly arguments?: TmJsonObject; readonly include?: readonly string[]; readonly returnEntities?: boolean;
  readonly answered?: (answer: 'continue' | 'skip' | 'cancel') => void; // told each answer to a warning (§9.3)
}
type TmEntityActionOutcome =
  | { readonly kind: 'entities'; readonly result: TmEntitiesResult }  // spec 0016 §3.6's envelope
  | { readonly kind: 'own'; readonly result: TmJson }                 // the action's own result
  | { readonly kind: 'job'; readonly jobId: number }                  // an action whose metadata declares result 'job'
  | { readonly kind: 'declined' };                                    // the user cancelled a confirmation (§9.3)
interface TmEntitiesResult<T = TmJsonObject> {                       // spec 0016 §3.4; null members are omitted
  readonly ids: readonly TmId[];                                      // in the stack's key type (spec 0016 §3.2)
  readonly entities: readonly T[];
  readonly related?: Readonly<Record<string, readonly TmJsonObject[]>>; // related rows by entity
  readonly extras?: Readonly<Record<string, TmJson>>;                 // extras by name
}
interface TmActionDialogContext<A> {                                  // what a declared dialog injects
  readonly entity: string; readonly action: TmEntityActionDescriptor; readonly ids: readonly TmId[];
  readonly initial: Partial<A>;                                       // arguments the invoker supplied, else {}
  readonly running: Signal<boolean>;                                  // a run is in flight
  run(args: A, options?: TmActionDialogRunOptions<A>): Promise<TmEntityActionOutcome | null>; // null: errors shown
  close(outcome?: TmEntityActionOutcome | null): void;
  guard(check: (() => boolean | Promise<boolean>) | null, unsaved?: () => boolean): void; // check: asked before the user's own ways of closing, false keeps it open; unsaved: whether it holds input a reload would lose (spec 0024 §4.4)
}
interface TmActionDialogRunOptions<A> {
  readonly form?: FieldTree<A>; readonly keepOpen?: boolean; readonly ids?: readonly TmId[];
  readonly action?: string;                                           // another of the entity's actions; default the dialog's
  readonly include?: readonly string[];
  readonly rethrow?: readonly TmApiErrorKind[];                       // kinds that reject instead of listing
  readonly report?: (outcome: TmEntityActionOutcome) => TmEntityActionOutcome; // what the dialog reports in the outcome's place
  readonly failed?: (error: unknown) => void;                         // told each failure the dialog shows
}
declare function injectTmActionDialog<A = TmJsonObject>(): TmActionDialogContext<A>;
```

- **The body** follows spec 0016 §2.3 and posts to `{segment}/{name}` through `TmApi.write`:

  | Action | Body |
  |---|---|
  | `result: 'entities'` | `{ ids, returnEntities, include, arguments? }`; `include` only with `returnEntities: true` |
  | `singleTarget` | `{ id, arguments? }` |
  | any other | `{ ids, arguments? }` |

- **Defaults.** `include` is the descriptor's `extras`, `permissions` included, and
  `returnEntities` is true. Bulk callers pass `returnEntities: false` and re-read their list (spec
  0030 §12.2).
- **Which actions appear.** A non-built-in `entity` action appears when `visible` admits it, and it
  either takes no arguments, lists `fields` with a control for each (spec 0029 §2.2, §12.2), or
  declares a `dialog`. It is enabled when the user `allows` it and the record does not refuse it;
  a refused action shows disabled, with its reason (§10.1). Other actions, and every `api` action,
  never appear; a development warning names them.
- **The generated dialog** is a `TmModal` (`md`, full screen below `sm`), titled with the action's
  label.
  - Each field the tenant's shape admits, in order, gets one `tm-form-field` and `tm-value-editor`,
    labelled by its descriptor's `label` (spec 0029 §4.2), `required` per the field, and a picker
    when `value.target` is set.
  - The footer holds Cancel and the action's label (primary, or danger when destructive).
- **A declared dialog** builds its own form from `initial`. It may guard the user's ways of closing
  it with `guard`; `close()` is never guarded.
- **`run`** executes under the busy overlay, through `TmConfirmations.run` (§9.3) with the action's
  `ids`, so a warning on some of them offers "Continue without these". The dialog stays open while
  it runs, so its action button shows `pending` (spec 0005 §3) in the click's frame (§10.1), which
  `running` drives.
  - *Errors.* A 422 whose paths start with `arguments` maps onto `form` by §8.5's walk. Every other
    validation or business error lists in a `tm-alert` atop the dialog, and `failed` is told each.
    A kind named in `rethrow` lists nothing: `run()` rejects with its `TmApiError`, so the dialog
    reads the problem itself (spec 0032 §4.3's `partial-failure`).
  - *Step-up and an ended session* go to `TmErrorPresenter`, not to the alert: a step-up asks
    before it signs in again, and an ended session shows its own expiry dialog. The dialog stays as
    it was. The action is never replayed after authentication; the user runs it again. Only when
    the presenter's code fails to load does the alert show the error.
  - *An unknown outcome.* A failure that leaves open whether the action ran says so in the alert, in
    the presenter's words (spec 0024 §11), unless the action's metadata declares `mutation: false`.
  - *A lost result.* After `committed-result-lost`, the action has run, so the dialog closes and
    never offers to run it again. The page shows the error.
  - *Outcomes.* `keepOpen` keeps the dialog to show the outcome; `ids` retries a subset (spec 0032's
    invitations). `report` gives the outcome the dialog reports in place of the run's, so a dialog
    that shows a secret keeps it to itself.
- **Without arguments,** an action runs at once, unless it declares a `dialog`. A destructive one
  runs after the dispatcher's confirmation. The assistant origin opens the dialog filled from its
  arguments.
- **Confirmation.** A destructive action (metadata `destructive`) confirms through the
  dispatcher (spec 0026 §9.5) with its declaration's `confirm`, else the platform default: title
  `tm.entity.confirmAction`, "Run “{action}” on {n, plural, one {this item} other {# items}}?", and
  message `tm.entity.confirmActionMessage`, "This can't be undone." The host adds `{ action, n }`,
  `action` being the action's label.
- **After success,** an `entities` result replaces the server copy, its `permissions` entry
  included; any other kind re-reads the record; then the host calls `markStale`. A `declined`
  outcome changes nothing. A `job` outcome comes only from an action whose metadata declares
  `result: 'job'` (spec 0029 §2.2), never from the shape of an answer. It toasts "Started in the
  background." with Track, which opens the job's details page (spec 0028 §8.1).

**Example —** Acme's `set-credit-limit` (spec 0018 §1.4) needs no client code. Its metadata lists one
field, `{ name: 'creditLimit', labelKey: 'Acme_Customer_CreditLimit', required: true, value: { type:
'decimal', nullable: false, scale: 4 } }`. So "Set credit limit" opens a dialog with one number
field, and entering 250,000 on customer 77 posts:

```json
POST customers/set-credit-limit
{ "ids": [77], "returnEntities": true, "include": ["permissions"], "arguments": { "creditLimit": "250000" } }
```

## 11. Drafts, the leave guard, and refresh versus leaving

Edit mode survives a reload through a session-storage *draft*, and leaving inside the app asks
first. This section decides what a draft holds, when it restores, and when the guard asks.

### 11.1 What a draft holds

```ts
// @tellma/core (types only); stored by TmDrafts under the source's draftKey (spec 0025 §11)
interface TmDetailsDraft {
  readonly v: 1; readonly mode: 'edit' | 'create';
  readonly contract: string;                          // TmApi.fingerprint(source.writeRoute) (spec 0024 §10.1), awaited as edit or create mode starts, before any draft write; '' when null
  readonly model: TmJson;                             // the working copy, or what the source's draftOf keeps (§3.1); plain JSON (spec 0024 §10.4)
  readonly baseModifiedAt: string | null;             // the stamp the save will send; null in create mode
  readonly clonedFrom?: TmId;                         // a create from ?clone=
  readonly savingAt?: number;                         // set just before a write, cleared once its outcome is known
  readonly withheld?: true;                           // the edit changed a secret, which the draft leaves out
  readonly unkept?: number;                           // held cells (§4.1), whose text the draft leaves out
  readonly uploads?: readonly TmBlobDescriptor[];     // staged blobs the model references, for previews
  readonly tabs?: Readonly<Record<string, string>>;   // tabs id → selected tab id
}
```

- **Written** on every change of `model`, the tabs or the held cells, while `model()` differs from
  `base` or a collection holds a cell, through `TmDrafts.save`. Writes are debounced and flushed on
  `pagehide`. A picked file that still uploads writes no draft by itself.
- **A held cell** (§4.1) keeps its base value in the draft, since the model has only its cleared
  one; on a new row it stays cleared. `unkept` counts these cells.
- **Secrets** are never written: a field registered with `secret` is left out of the model (§4.1).
- **Cleared** on save success, Cancel, Discard, Reload in the conflict dialog, delete and sign-out.
  Picker modals keep no draft (§15).
- **One create draft per entity per tab.** A clone shares the `new` key; `clonedFrom` tells them
  apart.

### 11.2 When edit mode returns

| On opening | Draft in this tab | Result |
|---|---|---|
| `/{segment}/5` | `mode: 'edit'` | read the record (related, extras), then edit mode with the draft's model and `baseModifiedAt`, and the notice |
| `/{segment}/new` | `mode: 'create'`, no `clonedFrom` | create mode with the draft |
| `/{segment}/new?clone=5` | `clonedFrom: 5` | create mode with the draft; record 5 is not read |
| `/{segment}/new?clone=5` | another or no `clonedFrom` | the draft is discarded; a fresh clone |

- **A source with `resume`** (§3.1) lays the draft over the fresh read itself. It returns the
  working copy, which carries the stamps the save sends, and says whether the server changed what
  the draft changes, in place of the `modifiedAt` comparison below.
- **A changed contract.** When the draft's `contract` differs from the current build's
  fingerprint, the save's shape or meaning may have changed, so the host reconciles instead of
  adopting:
  - it walks the draft against the current descriptor and keeps a member whose json name exists
    with a compatible kind, nullability and enum value; child rows match by id, recursively;
  - it fills every member the draft lacks from the fresh read (edit) or the create defaults
    (§3.6), drops the rest and any `uploads` entry whose path is gone, and keeps
    `baseModifiedAt`, so §9.1 still guards;
  - it never clears the draft for a mismatch. When nothing maps (the page or entity is gone), the
    notice says so.
- **Held cells.** The notice adds the draft's `unkept` cells to the changes that couldn't be carried
  over. The same holds within a page: when a collection's grid goes away, its held cells take their
  base values back, and the status strip says "{n, plural, one {# change} other {# changes}} couldn't
  be carried over."
- **A draft that cannot be opened.** The code that restores a draft is a lazy chunk (§1). If it
  cannot load, the record opens without the draft and the status strip says "Your unsaved changes
  couldn't be loaded. They are kept: reload the page to try again." The stored draft is neither
  replaced nor cleared until a later open has read it.
- **The notice** shows in the status strip, in one version, the first that applies:
  - with `savingAt`, after a reload or close during a write: "Your last save may have finished.
    Check the record before saving again." A committed save meets its own stamp, which §9.1's
    self case explains;
  - after a reconcile: "{displayName} was updated while you were editing. Your changes were
    restored; check them before saving.", with the distribution's name (§5.1);
  - when the server's `modifiedAt` differs from `baseModifiedAt`: "This record changed since you
    started editing. Saving will ask how to resolve it." The old stamp is kept, so Save meets the
    concurrency dialog (§9.1);
  - otherwise: "Your unsaved changes were restored."

  "{n, plural, one {# change} other {# changes}} couldn't be carried over." follows any version when
  the draft left out held cells, and the second one also when the reconcile dropped something; `n`
  counts both.
  When the edit changed a secret the draft did not keep, any version adds "Secret values weren't
  kept. Enter them again before saving."
- **Covered:** a reload, step-up and expiry sign-in (spec 0024 §8.3, §8.6), the outdated-client
  reload, Back from another site, and "reopen closed tab".
- **Not covered:** a new tab on the same URL.

### 11.3 The leave guard (in-app)

```ts
// @tellma/core/details — the host calls it, for every page it hosts (the report studio's included, spec 0034 §12.1)
declare function tmLeaveGuard(check: { readonly dirty: Signal<boolean>; readonly busy?: Signal<boolean>;
    readonly discard?: () => void },  // what Discard changes does before the page leaves
  destroyRef?: DestroyRef): void;     // registers with the routed page's scope while the caller lives
```

- **When.** The page route's `canDeactivate` (spec 0024 §9.2) runs the checks registered in its
  page scope on every router navigation away: links, the launcher, pins, Back and Forward. Clean
  pages leave silently, and `busy` refuses (§8.7).
- **The dialog** is `TmDetailsDialogs.leave()`: "Leave without saving?" / "This record has unsaved
  changes. They're lost if you leave now.", with Discard changes (ghost) and Stay (primary,
  focused). Discard runs the check's `discard`, which on a details page clears the draft, and allows
  the navigation. Stay or Escape refuses it, and history stays put. So does a question that cannot
  load (§9).
- **Exempt:** the host's own navigations (after a create's save, `createdUrl` included, clone,
  delete, §9.2's Discard). Also exempt are full-page navigations (step-up, sign-in), which the
  draft covers. Sign-out asks through spec 0024 §8.4.

### 11.4 Refresh versus leaving

The browser cannot tell a reload from leaving, so the page never prompts while dirty. The draft
returns a reload to edit mode instead (§11.2).

- **Why no prompt.** `beforeunload` fires alike for a reload, a close and a navigation away. It
  shows only browser text and needs sticky activation.
- **The one loss** is closing the tab. `beforeunload` is armed only during a write (§8.7).

## 12. Paging through search results

A record opened from the search page steps to its neighbours in the list's order, across page
boundaries. Returning to the list shows the page the user ended on. The pager shows from `sm` up
(§5.2).

**Loading.** The pager is a lazy chunk. The search page starts loading it when it opens a row, in
parallel with the navigation and the record's read. A row that opens a declared `rowLink` starts no
such load, since the link may lead anywhere. A direct link, or a navigation that carries no search
origin, never downloads it. While it loads, Refresh waits, so the trailing group appears whole, for
three seconds at most. A load that lands later still shows the pager, and one that failed is tried
again with the next record that carries a search origin.

### 12.1 The source

1. **Link.** The search page opens a row with router `state: { tmFrom: <page-state key>, tmPage }`
   (spec 0030 §4.4). The key is kept in `history.state`, so it survives a reload but not a new tab.
2. **Recall.** The host recalls the search snapshot with
   `TmPageState.recall<TmSearchSnapshot>(tmFrom)`. When the entry's page differs from the
   snapshot's, §12.2's Back rule reads it first. When there is no snapshot, or it does not hold the
   id, no pager shows and it takes no space.
3. **The entry's page.** Every record entry carries `state: { tmFrom, tmPage }`, the list page it
   belongs to. The search page's open sets it (spec 0030 §7.2), and so does the pager's push
   (§12.2).
4. **Position** is `(page − 1) × size + index + 1`. Spec 0023 §8.1's `tm-pager mode="item"` shows
   it, with `[index]` the position, `[total]="result.total"` and
   `[totalIsLowerBound]="result.capped"`: "52 / 293", or "52 / 10,000+". An unpaged tree counts its
   rows.

### 12.2 Stepping

- **Within the page.** The host calls `router.navigate(TmUrls.details(entity, neighbour), { state:
  { tmFrom, tmPage } })`, pushing one history entry per record. The pager's position moves on the
  click, the held record stays under the progress bar until the neighbour lands (§3.3), and the
  search snapshot is remembered with `highlight` set to the neighbour.
- **At an edge**, when `snapshot.request` is not null and a neighbour page exists:
  1. the pager's position moves and the current record stays under the progress bar; another
     press is refused until the page read lands;
  2. the host reads `snapshot.request.route` with `{ ...request.body, skip, take: size,
     includeCount: true }` under its signal, so the list's own select, filters, named filters and
     order apply;
  3. an empty answer or a failed read disables the arrow. Otherwise the host remembers a new search
     snapshot under the same key: `query.page ± 1`, the new `canonical`, `result` and `ids`,
     `highlight` set to the target, and `supersedes` set to the old `canonical` (spec 0030 §4.2);
  4. it navigates to the new page's first id (next) or last id (previous), as within the page.
- **Without a request.** With `request: null` (spec 0030 §15.1), paging stays within `ids`. The
  arrow at either end is disabled.
- **Back across an edge.** When the host opens, Back included, with a `tmPage` that differs from the
  snapshot's `query.page`, it reads that page through `snapshot.request` as an edge step does,
  under the progress bar, and remembers it with `highlight` set to the record. So Back walks the
  records in reverse, and the list's own entry then matches the snapshot.
- **Back to the list.** The crumb links to the snapshot's canonical URL. A jump straight to the
  list's history entry, past the record entries, lands on the old page's URL; spec 0030 §4.2 then
  adopts the snapshot whose `supersedes` equals it and replaces the URL, with no request.
- **Gaps.** A neighbour deleted since the search shows the not-found state, with the pager live.

**Example —** Farah opens customer 52 of 293 from page 2 (size 50) and presses next 49 times: the
last press reads `skip: 100, take: 50`, writes page 3 into the snapshot and opens its first row,
record 101. Back shows record 100 at once from its own snapshot (§13) and reads page 2 again. 48
more Backs reach record 52, and one more the list on page 2, with record 52 highlighted.

## 13. State restoration

Returning to a record within the app shows it as the user left it: data, tabs, collapsed cards, and
the scroll of the band, the aside and every scrollable card.

```ts
// @tellma/core (types only); TmPageState value under tmPageStateKey('/17/sales-invoices/1284')
interface TmDetailsSnapshot {
  readonly entity: TmJsonObject; readonly related: Readonly<Record<string, readonly TmJsonObject[]>>;
  readonly extras: Readonly<Record<string, TmJson>>;
  readonly tabs: Readonly<Record<string, string>>;    // tabs id → selected tab id
  readonly cards: Readonly<Record<string, boolean>>;  // card id → expanded
  readonly scroll: { readonly body: number; readonly aside: number;
                     readonly panels: Readonly<Record<string, number>> }; // panels: scrollable card id → scroll
}
```

- **Remembered** when the host is destroyed or re-keyed with `status` `ready`, before a clone, and
  under the target route's key before a create lands on `createdUrl` (§8.3). Each landing of a new
  server copy, from a read, a save or an action, is remembered too: it replaces the tab's entry and
  clears its stale mark. An entry holds the server copy. Source pages remember nothing.
- **Restored** when `recall(key)` holds a snapshot. The record renders at once with no request. Tabs
  and cards apply before the first render, and scroll after it. Child grids restore their own scroll.
- **Stale** (`isStale(key)`, spec 0025 §10): the held record renders at once, and a read refreshes
  it under the progress bar (§3.3). A record of a `volatile` entity (spec 0029 §3) is always stale
  on return.
- **Refused.** A read that fails with `forbidden` or `not-found` forgets the snapshot (spec 0025
  §10), so the next return loads the record as §3.3 does.
- **A draft wins** for the working copy (§11.2). The read still runs, for the stamp check.

## 14. The child-row deep link

A child-row deep link, `/{t}/{segment}/{id}?child={Collection}:{childId}`, opens a record at one
child row. The page opens the tab that shows the collection, scrolls to the row and flashes it once.
A layout takes part only by naming each tab's collection.

### 14.1 Flow

1. The host parses `child` (`Lines:42`) into `childTarget`. A malformed value is ignored.
2. After the record loads, the host selects the `tm-details-tab` whose `collection` is `Lines`.
   Without one, it finds a `tm-child-grid collection="Lines"` outside tabs.
3. Once the grid registers and its bindings have rendered the row, the host calls `reveal(42, {
   flash: true })` (spec 0010 §C.8), from an `afterRenderEffect`: a plain `effect` runs before the
   grid's bindings update, when the grid does not hold the row yet. It politely announces "Showing
   line 42", or the row's display name. Focus stays on the title.
4. The host removes `child` from the URL (`replaceUrl`) and clears `childTarget`. So a reload, pin
   or recent never flashes again.

| Case | Result |
|---|---|
| no tab or grid for the collection | the record opens; the strip notice "This page doesn't show {collection label}." |
| the row is not in the collection | the tab opens; the strip notice "That line no longer exists." |
| the record is not found | the not-found state (§3.5) |

### 14.2 Who builds the link

`TmUrls.details(owner, ownerId, { collection, id })` (spec 0024 §9.4). A drill-through from a report
rooted at a child entity selects the child's parent key to know `ownerId` (spec 0034 §8.3).

### 14.3 Hatch pages

A `page` hatch reads `childTarget()` and reveals the row; the host clears `child` after that render.

## 15. The picker pages (Create… and Edit…)

`TmDetailsPickerPage` is the entity picker's create and edit page (spec 0029 §14.4, spec 0006 §6).
It runs the same host and layout in a `TmModal` of size `lg` (full screen below `sm`), over
`tmEntitySource` with no draft. A picker inside it opens a second modal.

| Aspect | Routed page | Picker modal |
|---|---|---|
| entry, mode | the route; view first | spec 0029 §14.4's `context { entity, filter, kind: 'create' \| 'edit' }`; create, or edit at once |
| create defaults | §3.6 | §3.6, then the typed text in the display-name source's active slot (`name2` for an Arabic user) |
| header | crumb, title, toolbar, pager | the modal's title, "{entity plural} › {record}" (`tm.details.pickerTitle`): "Customers › New", or "Customers › Al Noor Trading"; Cancel and Save in the footer |
| band | the whole region under the header | the same band, its grey and padding run to the modal's edges |
| success | view mode | `close({ id, label, item })`: the display name and the saved entity |
| record gone (edit, 404) | the not-found state | `close(null)` |
| dismiss while dirty | the leave guard | `canDismiss` asks `TmDetailsDialogs.leave()` |
| drafts, page state, paging, `child` | yes | none |
| child grid ids (§6.4) | `details:<entity>:<collection>` | `picker.details:<entity>:<collection>`, with spec 0030 §17's depth rule for a nested picker modal |
| page context | routed `details` | an overlay `details` context (spec 0026 §9.2) |

## 16. Page context, the form context and page actions

The host publishes the `details` context (spec 0026 §9.3) from state it already holds, so a layout
writes nothing. A source page publishes kind `settings` the same way, with `category` from the
source (§3.1). In the table, quoted values are those of Acme's sales-invoice page.

| Member | Value |
|---|---|
| `kind`, `routeTemplate`, `entity` | `'details'`, `'/:t/sales-invoices/:id'` (or `…/new`), `'acme.SalesInvoice'` |
| `title`, `status` | the display name (create: "New sales invoice"); the host's `status` |
| `state` | spec 0026 §9.3's `details` minimum; `tab` maps a tabs id to its selected tab, `child` is `'Lines:42'` |
| `visible` | the selected tab's child grid, else the first rendered one: its `visible()` (§4.1) |
| `errors` | the summary's items (`source: 'validation'`, `path` PascalCase: `Lines[1].Amount`); the read failure or the last write failure (`source: 'request'`, with `traceId`) |
| `actions` | §10.1's actions |

- **`form`** exists in edit and create modes. `TmFormContext.fields` lists every registered field and
  every cell of a registered child grid as `{ path, labelKey, label, value, errors, editable }`.
- **`propose(path, value)`** writes the value through the field's node and adds the path to
  `assisted` until the user edits that field. It never saves. It returns false in view mode or on a
  read-only node.
- **Dialogs** (conflict, deletion, leave, action dialogs, the picker modal) register overlay contexts.

## 17. Testing

Every suite runs on PR.

- **Unit (vitest):** the path splitter and `FieldTree` walk (children, unknown segments, the root,
  `arguments`); the clone strip; create defaults; dirty by reference; §11.2's table, a source's
  `draftOf` and `resume`, and a withheld secret; paging arithmetic and edge reads; snapshot rules;
  §10.4's body selection; exact totals with `TmDecimals`; draft reconcile vectors (a renamed member,
  a kind change, a removed enum value, a renamed child collection, a same-shape contract change) and
  the notice order.
- **Harness** (`TmDetailsPageHarness`, fake `TmApi`, fake clock):
  - load; Edit focusing the first editable field on screen, else the title; Cancel with and without
    changes; Save 200, where create replaces the URL; a create landing on `createdUrl` with its
    snapshot and no request, and a `savedAnnouncement` replacing "Saved"; a clean Save in edit mode
    sends nothing;
  - validation rules loaded with the layout, and a load that fails or resolves without rules showing
    the error state, whose Try again loads both;
  - a pending and an invalid child cell refusing Save, by the button, `Mod+S` and `save()`, with the
    cell named and revealed;
  - uploads: Save waiting for a running one; a failed one writing nothing and named in the summary;
    a rejected child file leaving the model; a retryable one keeping its row; a failed replacement
    keeping the previous image;
  - Refresh, a step and a stale return keep the held record under the bar, Edit (and on a step the
    record actions) disabled, and no template instantiated while loading with nothing held; a
    quiet refresh with no bar and no `aria-busy`;
  - 422 with field, child-row, unregistered and root errors, and "Fixed" items; a 422 and a client
    error on an unvisited tab instantiating it, the items buttons and the tab's dot shown; a
    collapsed card's error dot and `focus()` expanding it;
  - permission-disabled Edit, New and menu items with their reasons; `ReadOnly` and `Frozen`
    reasons winning over a missing grant; row-level refusals by `outside-filter` and by a rule key;
  - 409 with each choice, and the self and no-author cases; 404 Discard; §8.6's presenter calls, an
    unknown outcome offering Close alone in edit and create mode, and Try again only after a
    failure that proves nothing committed; the step-up draft;
  - confirmations: one 409 with two warnings confirmed in one dialog and resent with both keys;
    Cancel keeping edit mode; a conflict, Overwrite, then a warning resending `Override` and the
    key; "Continue without these" on a bulk action; the fifth round failing; a `declined` action;
  - the toolbar at each width: Edit and Cancel as icons below `sm`, no pager there; focus after Save
    and Cancel on Edit, on the More actions trigger and on the title;
  - the status strip drawn only with a message; the band as a tab stop when it scrolls and holds
    nothing focusable;
  - the compact header: no toolbar row or pager, the band, the action bar's menu and its below-`sm`
    move; a card section holding tabs, and the development error without the attribute;
  - delete; activate; entity actions with the generated and a declared dialog, a
    metadata-destructive action without a declaration confirming with the default text, argument
    errors, `keepOpen`, `rethrow` (a `partial-failure` rejecting `run()` while a 500 lists in the
    alert), a step-up and an ended session going to the presenter with the dialog kept, a
    `committed-result-lost` closing it, and a declared `job` result;
  - an action with a `visible` registering only once the record lands;
  - the overlay's start (§10.1): Save and a dialog's action button busy in the click's frame with
    the scrim after 200 ms; immediate after a menu item, a confirmation and the conflict dialog;
  - paging within and across pages, pushing per record; Back across an edge re-reading the page;
    `supersedes` on a jump to the list's entry; within `ids` with `request: null`; the pager's chunk
    loaded from a row's open and never from a direct link, and Refresh usable when it fails;
  - a `changes` move while editing a source with `rebase`, and one without it re-reading after the
    edit;
  - leave guard Discard and Stay; a source page with `validate` problems and the step-up notice; a
    hatch with `edit: 'page'`, and a `tm-details-page` over the same entity on another route still
    entering edit mode; a hatch with `refresh: 'page'` (no `details.refresh`, its own action
    calling `refresh()`); picker create and edit, over a same-entity page with its child grids live
    under their own ids.
- **E2e on Acme** (Playwright; Chromium, `@cross-engine` on Firefox and WebKit): warm launch with
  requests held; reload during edit restores the draft; reload during a save (the `savingAt`
  notice, then the self conflict); a reload into a build with a changed save contract; Back during
  a save refused, history intact; a two-context conflict and Overwrite; step-up return;
  `?child=Lines:42` flash; paging across a page, then Back through the records to the list;
  image upload, preview, save, replace; attachments; the keyboard-only path; geometry; 390, 768, 992
  and 1440 px in `en` and `ar`.
- **Axe:** view, edit, loading, refreshing and error states; the strip collapsed and expanded;
  every dialog; the aside; tabs and cards with error dots; a card with tabs in its section in view
  mode; the compact header; disabled actions with reasons; light and dark, LTR and RTL.
- **Budgets:** §1's budget lines.

## 18. Definition of done

- **Behaviour.** §3–§16 behave as stated and every §17 suite is green.
- **UI rules:**

| Rule | How this design meets it | Pinning test |
|---|---|---|
| Instant warm launch | the header, toolbar and the layout's labels render from descriptors, access, the display-name cache and the search snapshot, and so does the pager for a record opened from search; only the record's read waits (§3.3, §12) | spec 0024's `warm-launch.spec` on `/17/customers/5` and `/17/sales-invoices/1284` with every request held: title row, toolbar, labels and skeletons within 1 s |
| Instant feedback | Edit, Cancel, New and paging change the screen in the click's frame: a step moves the pager and shows the bar over the held record, and Refresh shows the bar; Save spins in the click's frame and the page turns inert at once; commands whose trigger has closed show the overlay at once (§3.3, §3.4, §5.2, §8.1, §10.1) | `details-feedback.spec` (a rAF probe after Edit, Cancel, New, next, Refresh); harness: Edit sends nothing |
| Non-blocking | reads abort on leave and are superseded by paging; the held record stays interactive; writes block only while in flight (§3.3, §8.7) | `paging-aborts.spec`: three fast nexts, two aborted reads, one applied |
| Stable layout | equal field geometry in both modes; an end-anchored trailing group; fixed child-grid heights; fixed badge, counter and error-dot boxes; the overlaying bar; a strip whose message moves the band once, by its own height; summary items that never leave (§5, §6, §8.4) | `details-geometry.spec`: boxes of row 1, the trailing group, every field and the grid identical across load, Edit, typing, adding a row, fixing fields and Cancel, and within the band across a failed Save, which moves the band by the strip's height alone |
| RTL | logical properties; the aside at the inline end; mirrored chevrons; "52 / 293" in a `dir="ltr"` isolate; the title's display name in `tm-display-name`, with no bidi control characters (spec 0024 §7.9); every field in the page's direction, numbers at its start edge | every §17 e2e in `ar`; `details-rtl.spec` |
| WCAG AA | focus moves and one polite region (next bullet); icon and text cues; 24 px targets; a band the keyboard can always scroll (§5.3) | `details-keyboard.spec`: F2, a field and a grid cell, Mod+S, a 422 fixed from the summary, the conflict dialog, delete; the axe battery |

- **WCAG AA in detail.** Focus moves: Edit → the first editable field on screen, else the title;
  Save and Cancel → Edit, else More actions, else the page heading (§5.4); a failed Save → the
  summary; dialogs → the primary choice and back. One polite region announces "Editing {name}",
  "Saved" or the page's own text, "Showing line 42", and the record's name after paging.
- **Page context.** `details` per §16, `settings` from source pages, overlays for every dialog.
- **Telemetry** (closed properties, spec 0026 §3.2):
  - timings: `tm.details.load { source: network | state | stale, outcome: ok | not-found |
    forbidden | error }`, `tm.details.save { mode: edit | create | clone, outcome: ok |
    client-invalid | validation | conflict | declined | deleted | step-up | error, errors: 0 |
    1-3 | 4+ }`,
    `tm.details.upload { outcome: ok | rejected | error }`;
  - events: `tm.details.edit { via }` (sampled), `tm.details.conflict { choice: reload | overwrite |
    dismiss, self }`, `tm.details.draft-restored { mode, stale, saving, reconciled }`,
    `tm.details.leave-guard { choice: discard | stay }`, `tm.details.page { direction,
    crossedPage }` (sampled),
    `tm.details.child-link { outcome: found | row-missing | no-target }`, `tm.details.action {
    action, outcome }`, `tm.details.confirm { choice: continue | skip | cancel, warnings: 1 | 2+ }`.
- **What Acme adds** (server side: spec 0018 §1.4):
  - `customer-details` (§2, plus `Image`) with §7.2's rule and the generated `set-credit-limit`
    dialog;
  - `sales-invoice-details` with a header card, §6.6's tabs, `related-documents` in the aside, the
    audit card and the promoted `close`;
  - `my-center-details` (spec 0032 §6) with `TmGlCenterFields` and `Manager` (`TmFieldGroup`, a
    tree's two deletes).

## Decisions record

1. **The host owns the lifecycle; a layout is 17 lines of markup** — rejected: a base class
   layouts extend (coupled to internals), a service each layout wires (boilerplate in every
   layout), a generated form (a layout is the distribution's own markup) (§3, §4).
2. **One host over a source** — an entity route and Settings share one lifecycle (§3.1).
3. **One form per record, alive in every mode** — Edit copies nothing, and whether the working copy
   changed is a reference test; re-keying per record leaks no state (§3.1, §4.2).
4. **The layout renders while loading** — nothing moves when the record lands (§3.3).
5. **Save blocks; reads never do** — no optimistic write to roll back (§8).
6. **Errors in a status strip plus field errors, not a modal** — fixed in place. The strip takes a
   row of its own while it has a message, so it never covers a card; the shift is one row, once.
   Rejected: room kept above the cards for a strip that seldom shows (§5.3, §8.4).
7. **Server errors reach fields through one tree validator held by the host** — Signal Forms
   submission errors clear only on a value change and have no public reset (§8.5).
8. **A conflict offers Reload or Overwrite; a deletion offers Discard** — `Override` exists; a merge
   view and "Save as new" wait for evidence (§9).
9. **Continuous drafts, no prompt while dirty, `beforeunload` only during a write** — the
   browser cannot tell a reload from leaving. Rejected: a prompt whenever dirty (it fires on
   reload), `localStorage` drafts (they leak into new tabs) (§11).
10. **Paging pushes one history entry per record and crosses pages with the list's own request** —
    Back steps back through the records, re-reading a page when it crosses an edge, so the list's
    entry finds the page it belongs to; `supersedes` covers a jump straight to the list (§12).
11. **Returning restores the remembered record with no request** — unless spec 0025 §10 marked it
    stale (§13).
12. **The deep link opts in by naming each tab's collection** — rejected: a per-entity drill
    callback (code in every distribution), the parent only (no flash), rendering every tab (§14).
13. **Every extra is eager** — no extra in sight is heavy; lazy ones need a new operation (§6).
14. **Actions are page actions, run by one runner with a generated dialog in `/entity`** — every
    origin shares one path, and arguments need no client code (§10).
15. **A visible trigger carries the click's feedback; a closed one asks for the immediate overlay**
    — a fast save never blinks the page, and a command from a menu or a closed dialog still answers
    in its frame. Rejected: the scrim at once for every write, which blinks on every fast save
    (§10.1).
16. **One loading cue with the search page; field skeletons only for an un-held open** — a held
    record stays on screen under the bar, so stepping and refreshing never blank the page. A fresh
    open (from a list, a link, a pin) is common, and field skeletons keep it shift-free, while
    `tm-field` keeps custom controls to two states (§3.3, §6.2).
17. **A draft carries its save route's fingerprint and reconciles under a changed one** — only the
    fingerprint detects a same-shape change of meaning, and the notice admits what was lost
    (§11.2).
18. **Unvisited tabs render only after a failed save that needs them** — the cost falls exactly
    when an error would otherwise hide (§6.6, §8.4).
19. **Reports and dashboards take a compact header inside the host, not a page outside it** — they
    keep drafts, the leave guard and conflicts, and drop the toolbar row and the pager that
    reading a report never uses; the band holds parameters that wrap (§5.4).
20. **A warning asks before the resend, focused on Cancel, and its keys last one run** — unlike a
    conflict, the safe choice is not to proceed, and a later attempt is a new decision (§9.3).
21. **Tabs share their record's card through a section outside the field grid** — a view-mode `dl`
    cannot hold a tablist, and the tabs want flush edges (§6.1).
22. **A hatch that must act on Refresh owns the command (`refresh: 'page'`)** — watching `status`
    cannot tell a user's Refresh from a stale or post-action re-read, and it mirrors `edit: 'page'`.
    Rejected: a refresh event on `TmDetailsContext` (§3.7).

## Review flags

1. **An inline error summary, not a 422 modal** (§8.4). Alternative: a modal listing the errors.
   Flips on a preference for a blocking acknowledgement.
2. **The status strip pushes the cards down while it shows** (§5.3). Alternative: overlay the band's
   top edge, moving nothing. Flips if the shift disturbs users as a message appears.
3. **No `beforeunload` prompt while dirty** (§11.4). Alternative: prompt whenever dirty. Flips on
   data-loss reports from closed tabs.
4. **Clone keeps `unique` values** (§3.6). Alternative: clear them. Flips if the `Unique` error
   annoys.
5. **Delete returns to the list** (§10.2). Alternative: step to the neighbour. Flips if users delete
   in series.
6. **The aside sits beside the form from `lg`, not 768** (§5.3). Alternative: from `md` (768 px).
   Flips with a design review.
7. **Reload discards my edits; no merge** (§9.1); **deletion offers Discard only** (§9.2).
   Alternatives: a field merge; "Save as new". Flip on conflict or deletion frequency in real use.
8. **Every extra is eager** (§6). Alternative: a lazy extras operation. Flips when an extra slows
   every read.
9. **Child grids keep one height per mode** (§6.4). Alternative: grow with rows. Flips if users
   dislike scrolling inside long documents.
10. **Promoted actions are secondary; view values take the control height** (§5.2, §6.2).
    Alternatives: a filled workflow button; 26 px view values. Flips with a design review.
11. **No toast on save** (§8.3). Alternative: a "Saved" toast. Flips if users miss the switch.
12. **No details page without a `details` member** (Context; spec 0029 §7). An entity with the
    `details` operation and no layout, such as Acme's `acme.Currency`, gets no page. Nothing links
    to it, and `/{t}/{segment}/{id}` is the tenant not-found page, a server-built link (spec 0011
    §5.10) included. Alternative: a generated read-only form from the metadata. Flips if
    distributions leave many readable entities without a layout that users need to open.
