// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  input,
  type InputSignal,
  type Signal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TmEntities, TmLaunchCache, TmLocalization, TmPageActions, TmPermissions, TmServerText, TmTelemetry, TmUrls } from '@tellma/core';
import { ɵTmDetailsHeaderEnd } from '@tellma/core/details';
import { type TmPathNode, TmPathPicker } from '@tellma/core/path-picker';
import { ɵtmSlotName } from '@tellma/core/private';
import { TmBreakpoints } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmConfirm } from '@tellma/core-ui/confirm';
import { TmIcon, TmIconRegistry, type TmIconSource } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuItem } from '@tellma/core-ui/menu';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSplitter, TmSplitterPane } from '@tellma/core-ui/splitter';
import PanelLeftClose from 'lucide/dist/esm/icons/panel-left-close.mjs';
import PanelLeftOpen from 'lucide/dist/esm/icons/panel-left-open.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import Share2 from 'lucide/dist/esm/icons/share-2.mjs';

import { ɵTmReportStudioHandoff } from './tm-report-studio-handoff';
import { TmStudioChecks } from './tm-studio-checks';
import { TmStudioDefinition } from './tm-studio-definition';
import { TmStudioPreview } from './tm-studio-preview';
import { ɵTmStudioState } from './tm-studio-state';
import type { ɵTmStudioTarget } from './tm-studio-model';

// The report studio (spec 0034 §12): the details host's body in both modes,
// as create mode's hatch and as the edit page's layout. A dark panel at the
// inline start holds the fields column (the Root select and the path
// picker) and the definition column (the report type and the sections);
// a splitter parts it from the preview. Below `md` a toggle shows one or
// the other. The studio writes the host's working copy on every change, so
// Save, Cancel, the draft and the leave guard are the host's; on the edit
// page it re-enters edit mode on entry and after each save, while Cancel
// goes back to the report's page. The studio registers its Preview and
// Share actions itself, before the record lands, so they reach the
// header's action bar with Save and Cancel, Share disabled until the record
// and the user's grants on it are known, and with its reason when they do
// not allow it; in create mode the host holds Preview's place from its first
// frame, as the stored reports' declaration asks, and the studio's own
// Preview takes it over once its code arrives. The checks, in a chunk of their
// own, validate the definition as it changes, run the preview (Preview's
// run is theirs once they load), register the page context, and draw the
// problems badge, which leads the title row's end slot.

// Spec 0034 §12.2: the panel's default width.
/** The splitter's panel width by default, at `xl` and below. */
const PANEL = { xl: 560, below: 500 } as const;

/** The glyphs the studio's page actions draw that the app may not have registered. */
const ICONS = { 'refresh-cw': RefreshCw, 'share-2': Share2 };

/** The operations the stored reports' Share stands for. */
type TmShareOperation = 'action:share' | 'action:publish';

/** The next id suffix of a studio's headings. */
let nextId = 0;

/**
 * The report studio: a stored report's definition in a dark panel beside
 * its preview. It is the details host's body: the `create` hatch of the
 * stored reports, which takes `?root=` and `?clone=`, and the layout of
 * the studio's edit page.
 *
 * @example
 * ```ts
 * details: { create: () => import('@tellma/core/report-studio').then((m) => m.TmReportStudio) }
 * ```
 *
 * @tmA11yNotes The fields and the definition are regions named by their
 *   headings, each collapsible to a rail button that says what it shows.
 *   Every drop has a path that does not drag: Enter on a field, or a
 *   double-click on one with no fields under it, opens an "Add to" menu of
 *   the report type's targets, and the term lists reorder by keyboard. The splitter is a focusable separator.
 *   Adding a field is announced politely. A report the user may not
 *   edit, such as a standard one, keeps its panel readable and reachable by
 *   keyboard: its controls are read-only or disabled, nothing in it drags,
 *   and a notice says why.
 */
@Component({
  selector: 'tm-report-studio',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    TmButton,
    ɵTmDetailsHeaderEnd,
    TmIcon,
    TmMenu,
    TmOption,
    TmPathPicker,
    TmSegment,
    TmSegmented,
    TmSelect,
    TmSplitter,
    TmSplitterPane,
    TmStudioChecks,
    TmStudioDefinition,
    TmStudioPreview,
  ],
  providers: [ɵTmStudioState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-report-studio' },
  template: `
    <!-- The top row: below md, the Definition / Preview toggle; a standard report's notice, with Save a copy when the user may
    create. -->
    @if (!wide() || state.readOnly()) {
      <div class="tm-report-studio__top">
        @if (!wide()) {
          <tm-segmented size="sm" [ariaLabel]="text('view')" [value]="state.view()" (valueChange)="state.view.set($event ?? 'definition')">
            <tm-segment value="definition" [label]="text('definition')" />
            <tm-segment value="preview" [label]="text('preview')" />
          </tm-segmented>
        }
        @if (state.readOnly()) {
          <!-- A user who may not create reports is not told to save a copy. -->
          <p class="tm-report-studio__notice" role="note">
            @if (copyUrl(); as url) {
              {{ text('readOnly') }}
              <a class="tm-report-studio__copy" [routerLink]="url">{{ text('saveCopy') }}</a>
            } @else {
              {{ text('viewOnly') }}
            }
          </p>
        }
      </div>
    }

    <!-- The problems badge, at every width, leads the title row's end slot while the definition has problems: the slot
    packs toward the row's end, so its arrival with the checks moves nothing drawn. -->
    <ng-template tmDetailsHeaderEnd>
      @if (state.checks(); as checks) {
        @if (checks.problems().length > 0) {
          <ng-container [ngTemplateOutlet]="checks.badge() ?? null" />
        }
      }
    </ng-template>

    <!-- The checks: the validation, the preview's runs, the page context and its actions; the badge is their template.
    They load once the browser is idle, so opening the studio does not wait for them, or at the first edit when that comes
    first: an edit is checked and previewed in a browser that is never idle. A report the user may only view has no edit
    to wait for, and its parameters are the checks' to show, so there they load at once. -->
    @defer (when idle() || state.readOnly() || state.details.dirty()) {
      <tm-studio-checks />
    }

    <!-- The panel and the preview: side by side with a splitter from md, one at a time below. -->
    @if (wide()) {
      <tm-splitter
        class="tm-report-studio__split"
        [size]="state.splitter()"
        (sizeChange)="state.splitter.set($event)"
        [defaultSize]="panelSize()"
        [min]="420"
        [maxFraction]="0.66"
        [otherMin]="340"
        [ariaLabel]="text('panels')"
      >
        <section tmSplitterPane="start" class="tm-report-studio__panel" data-theme="dark">
          <ng-container [ngTemplateOutlet]="panel" />
        </section>
        <section tmSplitterPane="end" class="tm-report-studio__preview" [attr.aria-label]="text('preview')">
          @defer (on immediate) {
            <tm-studio-preview />
          }
        </section>
      </tm-splitter>
    } @else if (state.view() === 'definition') {
      <section class="tm-report-studio__panel tm-report-studio__panel--alone" data-theme="dark">
        <ng-container [ngTemplateOutlet]="panel" />
      </section>
    } @else {
      <section class="tm-report-studio__preview tm-report-studio__preview--alone" [attr.aria-label]="text('preview')">
        @defer (on immediate) {
          <tm-studio-preview />
        }
      </section>
    }

    <!-- The panel's two columns, each collapsible to a rail. -->
    <ng-template #panel>
      @if (state.rails().fields) {
        <ng-container [ngTemplateOutlet]="railed" [ngTemplateOutletContext]="{ column: 'fields', title: text('fields'), label: text('showFields') }" />
      } @else {
        <div class="tm-report-studio__fields" role="region" [attr.aria-labelledby]="fieldsId">
          <ng-container [ngTemplateOutlet]="head" [ngTemplateOutletContext]="{ column: 'fields', id: fieldsId, title: text('fields'), label: text('hideFields') }" />
          <!-- The root: readable stacks and child surfaces by plural label. -->
          <tm-select
            #rootSelect
            class="tm-report-studio__root"
            size="sm"
            [value]="state.root() || undefined"
            (valueChange)="chooseRoot($event)"
            [placeholder]="text('rootPlaceholder')"
            [aria-label]="text('root')"
            [readonly]="!state.editable()"
          >
            @for (option of state.roots(); track option.name) {
              <tm-option [value]="option.name" [label]="option.label" />
            }
          </tm-select>
          <!-- The fields: dragged into a target, or added by Enter, or a leaf's double-click, through the "Add to" menu. -->
          @if (state.root(); as root) {
            <tm-path-picker
              #picker
              class="tm-report-studio__picker"
              size="sm"
              [root]="root"
              mode="fields"
              [draggable]="!state.readOnly()"
              dateParts
              [ariaLabel]="text('fields')"
              (activate)="openAddTo($event)"
            />
          } @else {
            <p class="tm-report-studio__hint">{{ text('chooseRoot') }}</p>
          }
        </div>
      }
      @if (state.rails().definition) {
        <ng-container [ngTemplateOutlet]="railed" [ngTemplateOutletContext]="{ column: 'definition', title: text('definition'), label: text('showDefinition') }" />
      } @else {
        <div class="tm-report-studio__definition" role="region" [attr.aria-labelledby]="definitionId">
          <ng-container [ngTemplateOutlet]="head" [ngTemplateOutletContext]="{ column: 'definition', id: definitionId, title: text('definition'), label: text('hideDefinition') }" />
          @defer (on immediate) {
            <tm-studio-definition />
          }
        </div>
      }
    </ng-template>

    <!-- A collapsed column: a rail that opens it. -->
    <ng-template #railed let-column="column" let-title="title" let-label="label">
      <button type="button" class="tm-report-studio__rail" [attr.data-column]="column" aria-expanded="false" [attr.aria-label]="label" (click)="rail(column, false)">
        <tm-icon [svg]="openGlyph" />
        <span class="tm-report-studio__rail-label">{{ title }}</span>
      </button>
    </ng-template>

    <!-- An open column's heading, with the button that collapses it. -->
    <ng-template #head let-column="column" let-id="id" let-title="title" let-label="label">
      <div class="tm-report-studio__head">
        <h2 class="tm-report-studio__heading" [id]="id">{{ title }}</h2>
        <button type="button" tmButton variant="ghost" size="sm" [attr.data-column]="column" aria-expanded="true" [attr.aria-label]="label" (click)="rail(column, true)">
          <tm-icon [svg]="closeGlyph" />
        </button>
      </div>
    </ng-template>

    <!-- The "Add to" menu of a field: the report type's targets that take it. -->
    <tm-menu #addTo [items]="addItems()" [aria-label]="addLabel()" />
  `,
  styles: `
    /* The studio fills the details host's body region: the top row, then the split. Its size is the region's, never its
       content's, so its columns and its preview scroll on their own and the splitter's grip stays put as a taller preview
       lands; the band, which grows a page hatch to its content, would otherwise grow the studio with it. */
    :host {
      --studio-panel-bg: var(--ink-900);
      --studio-fields-bg: var(--ink-800);
      /* Spec 0034 §12.5: a hovered drop target's wash. */
      --drop-target-over-bg: color-mix(in srgb, var(--teal-400) 7%, transparent);
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      block-size: 100%;
      min-block-size: 0;
      contain: size;
    }

    .tm-report-studio__top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      padding-inline: var(--space-3);
    }

    .tm-report-studio__notice {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    .tm-report-studio__copy {
      color: var(--text-link);
      font-weight: var(--weight-medium);
      margin-inline-start: var(--space-1);
    }

    .tm-report-studio__split {
      flex: 1 1 auto;
      min-block-size: 0;
    }

    /* The dark panel: the fields column, then the definition column, each scrolling on its own. */
    .tm-report-studio__panel {
      display: flex;
      min-block-size: 0;
      background: var(--studio-panel-bg);
      color: var(--text-body);
    }

    .tm-report-studio__panel--alone,
    .tm-report-studio__preview--alone {
      flex: 1 1 auto;
    }

    .tm-report-studio__fields,
    .tm-report-studio__definition {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-block-size: 0;
      padding: var(--space-3);
      overflow: auto;
    }

    .tm-report-studio__fields {
      flex: 0 0 180px;
      background: var(--studio-fields-bg);
    }

    .tm-report-studio__definition {
      flex: 1 1 auto;
      min-inline-size: 0;
    }

    @media (width >= 1200px) {
      .tm-report-studio__fields {
        flex-basis: 200px;
      }
    }

    .tm-report-studio__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-1);
    }

    .tm-report-studio__heading {
      margin: 0;
      color: var(--text-strong);
      font-size: var(--text-sm);
      font-weight: 600;
    }

    .tm-report-studio__picker {
      flex: 1 1 auto;
      min-block-size: 0;
    }

    .tm-report-studio__hint {
      margin: 0;
      color: var(--text-muted);
      font-size: var(--text-sm);
    }

    /* A collapsed column: a 36 px rail whose label runs along it. */
    .tm-report-studio__rail {
      display: flex;
      flex: 0 0 36px;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
      padding-block: var(--space-3);
      border: 0;
      border-inline-end: var(--border-width) solid var(--border-subtle);
      background: var(--studio-fields-bg);
      color: var(--text-secondary);
      cursor: pointer;
    }

    .tm-report-studio__rail:focus-visible {
      outline: 2px solid var(--focus-ring);
      outline-offset: -2px;
    }

    .tm-report-studio__rail-label {
      writing-mode: vertical-rl;
      font-size: var(--text-sm);
    }

    /* The preview, on the subtle surface. */
    .tm-report-studio__preview {
      display: flex;
      flex-direction: column;
      min-block-size: 0;
      min-inline-size: 0;
      background: var(--surface-subtle);
      overflow: auto;
    }
  `,
})
export class TmReportStudio {
  /** The root entity a new report starts from: `?root=` in create mode. */
  readonly root: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The report a new one copies: `?clone=` in create mode, which the host copies; the studio prefixes the titles. */
  readonly clone: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The studio's state. */
  protected readonly state = inject(ɵTmStudioState);

  readonly #injector = inject(Injector);
  readonly #router = inject(Router);
  readonly #urls = inject(TmUrls);
  readonly #confirm = inject(TmConfirm);
  readonly #telemetry = inject(TmTelemetry);
  readonly #handoff = inject(ɵTmReportStudioHandoff);
  readonly #breakpoints = inject(TmBreakpoints);

  /** The Root select. */
  private readonly rootSelect = viewChild<TmSelect<string>>('rootSelect');

  /** The path picker, while a root is chosen. */
  private readonly picker = viewChild<TmPathPicker>('picker');

  /** The "Add to" menu. */
  private readonly addMenu = viewChild.required<TmMenu>('addTo');

  // The panel sits at the inline start, so its toggles' glyphs mirror in
  // right-to-left text, as the platform registers them.
  /** The glyph on a column's hide button. */
  protected readonly closeGlyph: TmIconSource = { node: PanelLeftClose, mirrorInRtl: true };

  /** The glyph on a collapsed column's rail. */
  protected readonly openGlyph: TmIconSource = { node: PanelLeftOpen, mirrorInRtl: true };

  /** The id of the Fields column's heading. */
  protected readonly fieldsId = `tm-studio-fields-${nextId}`;

  /** The id of the Definition column's heading. */
  protected readonly definitionId = `tm-studio-definition-${nextId++}`;

  /** Whether the panel and the preview show side by side: from `md`. */
  protected readonly wide: Signal<boolean> = this.#breakpoints.atLeast('md');

  /** The panel's default width: 560 px at `xl`, 500 px below. */
  protected readonly panelSize: Signal<number> = computed(() => (this.#breakpoints.atLeast('xl')() ? PANEL.xl : PANEL.below));

  /** The "Save a copy" link of a read-only report, the host's Clone, when the user may create a report. */
  protected readonly copyUrl = computed(() => {
    const id = this.state.details.id();
    return id === null || !this.state.details.can.create() ? null : this.#router.parseUrl(this.#urls.create('core.Report', { clone: id }));
  });

  // One of the checks' triggers, beside the first edit and a report the user may only view: the semantics of
  // `@defer (on idle)`, written as a signal the block reads with `when`. Angular keeps its idle trigger in
  // @angular/core, which the app's first load carries, so the built-in
  // trigger would add its scheduler to every page's first load.
  /** Whether the browser has been idle since the studio's first render: the checks load. */
  protected readonly idle = signal(false);

  /** The field whose "Add to" menu is open, with its Queryex text. */
  readonly #adding = signal<{ readonly node: TmPathNode; readonly text: string } | null>(null);

  /** The "Add to" menu's items. */
  protected readonly addItems = computed<readonly TmMenuItem[]>(() => this.#items());

  /** The "Add to" menu's name. */
  protected readonly addLabel = computed(() => this.text('addTo.title', { field: this.#adding()?.node.pathLabel() ?? '' }));

  /** Whether the studio has had its first ready frame. */
  readonly #entered = signal(false);

  /**
   * The `?root=` value the studio has taken: each value the query takes
   * applies once. A restored draft's root and a copy's stand over the
   * value the page opened with.
   */
  #rootTaken: string | undefined = undefined;

  /** Sets the studio up: the entry, the query's root, the edit page's automatic edit mode and the handoff. */
  constructor() {
    const details = this.state.details;

    // --- Spec 0034 §12.1: the edit page edits whenever the record is ready, viewed and editable ---
    effect(() => {
      if (details.mode() === 'view' && details.status() === 'ready' && details.can.edit() && !details.busy()) {
        untracked(() => details.edit({ quiet: true }));
      }
    });

    // --- The first ready frame in edit or create mode, or of a report the user only views: a restored draft, then
    // the create's query or the edit's handoff ---
    effect(() => {
      const mode = details.mode();
      if (untracked(this.#entered) || details.status() !== 'ready' || (mode === 'view' && details.can.edit())) {
        return;
      }
      untracked(() => {
        this.#enter(details.dirty());
        this.#entered.set(true);
      });
    });

    // --- Spec 0034 §12.1: `?root=` preselects a new report's root once the Root select lists it. The query can
    // change while the studio stays, as a link to the create page followed from it does: a root it then names
    // applies as the author's own choice would, asking first when terms would be lost ---
    effect(() => {
      const root = this.root();
      const state = this.state;
      if (!this.#entered() || !state.creating() || root === undefined || root === this.#rootTaken || !state.roots().some((option) => option.name === root)) {
        return;
      }
      this.#rootTaken = root;
      untracked(() => {
        if (state.root() === '') {
          // The query's root is where the new report starts, not an edit: the page stays clean.
          state.setRoot(root, true);
        } else {
          void this.chooseRoot(root);
        }
      });
    });

    // --- A create's first save hands the workspace to the edit studio it lands on ---
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.#leave());

    this.#registerActions();

    // --- The checks load on the browser's idle callback after the first render, else on the next task ---
    afterNextRender(() => {
      const ready = (): void => this.idle.set(true);
      if (typeof requestIdleCallback === 'function') {
        const id = requestIdleCallback(ready);
        destroyRef.onDestroy(() => cancelIdleCallback(id));
      } else {
        const id = setTimeout(ready);
        destroyRef.onDestroy(() => clearTimeout(id));
      }
    });
  }

  // Spec 0034 §12.9: the Preview and Share actions, which register with the studio, before the record lands.
  /**
   * Registers Preview, in both modes, and Share, on the edit page for its
   * whole life: disabled until the record and the entity model have loaded,
   * then enabled when the user may share or publish the report, and disabled
   * with the reason when not.
   */
  #registerActions(): void {
    const state = this.state;
    const details = state.details;
    const actions = inject(TmPageActions);
    const done = { outcome: 'done' } as const;

    // --- The glyphs the actions draw that the app has not registered ---
    const registry = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined);
    if (missing.length > 0) {
      registry.register(Object.fromEntries(missing));
    }

    // --- Preview: the checks' timed run once they load, the preview's own refresh before ---
    actions.register({
      id: 'studio.preview',
      labelKey: 'tm.studio.preview',
      icon: 'refresh-cw',
      group: 'primary',
      order: 30,
      enabled: computed(() => state.root() !== ''),
      invoke: () => {
        const checks = untracked(state.checks);
        if (checks === undefined) {
          state.refresh();
        } else {
          checks.run();
        }
        return Promise.resolve(done);
      },
    });

    // --- Share, on the edit page for the page's whole life ---
    // Whether the report's record and the user's grants leave share or publish open is known once
    // the record has landed and the entity model, which names the actions' grants, has loaded;
    // until then Share shows disabled with no reason. It is never removed, so its place in the
    // title row never moves: a user it is not open to sees it disabled with the reason, as a
    // permission-disabled action is (spec 0029 §7). Once known, a refresh's reload keeps it known.
    // The edit page routes a stored report, whose id is known as the studio starts; the create hatch has none.
    const id = untracked(details.id);
    if (id === null) {
      return;
    }
    const granted = this.#granted();
    const permissions = inject(TmPermissions);
    const entities = inject(TmEntities);
    const l10n = inject(TmLocalization);
    const serverText = inject(TmServerText);
    // Latched: once true the computed reads nothing more, so a later read of the record leaves it true.
    let loaded = false;
    const known = computed(() => (loaded ||= details.status() === 'ready' && entities.ɵmodel() !== null));
    const open = computed(() => granted('action:share') || granted('action:publish'));
    const reason = computed((): string | null => {
      // The operation the reason speaks of: Publish when it alone is open, else Share, whose grants are the reports' Share and Publish.
      const publish = !granted('action:share') && granted('action:publish');
      const operation = publish ? 'action:publish' : 'action:share';
      const refused = details.refused()[operation];
      // The tenant's state or a missing grant first, then the record's own refusal: outside the grant's filter, or a
      // server code, whose resource is the code with `.` as `_`.
      return !known()
        ? null
        : (permissions.disabledReason('core.Report', operation)() ??
            (refused === undefined
              ? null
              : refused === 'outside-filter'
                ? l10n.ɵtext('tm.details.outsideFilter', { permission: permissions.label('core.Report', publish ? 'Publish' : 'Share')() })()
                : serverText.message(refused.replaceAll('.', '_'))()));
    });
    const injector = inject(Injector);
    actions.register({
      id: 'studio.share',
      labelKey: 'tm.studio.share',
      icon: 'share-2',
      group: 'primary',
      order: 40,
      enabled: computed(() => known() && open() && reason() === null),
      disabledReason: reason,
      invoke: async () => {
        const { TmEntityActions } = await import('@tellma/core/entity');
        const outcome = await injector.get(TmEntityActions).dialog('core.Report', 'share', [details.id() ?? id]);
        // The dialog's last run changed the grants: the record's extras are read again.
        if (outcome !== null && outcome.kind === 'entities') {
          details.refresh({ quiet: true });
        }
        return done;
      },
    });
  }

  /**
   * Whether the user holds what an operation of the stored reports needs,
   * on this record: the record has not refused it, and the user's grants
   * allow it, or would but for a read-only or frozen tenant, whose refusal
   * Share shows as its reason.
   *
   * @returns The test, by operation.
   */
  #granted(): (operation: TmShareOperation) => boolean {
    const details = this.state.details;
    const permissions = inject(TmPermissions);
    const launch = inject(TmLaunchCache);
    const entities = inject(TmEntities);
    return (operation) => {
      if (details.refused()[operation] !== undefined) {
        return false;
      }
      if (permissions.allows('core.Report', operation)()) {
        return true;
      }
      // Refused: by the tenant's state alone when the user holds the grant itself.
      const tenant = launch.docs.tenant()?.state;
      if (tenant !== 'ReadOnly' && tenant !== 'Frozen') {
        return false;
      }
      const permission = entities.get('core.Report').actions.find((action) => `action:${action.name}` === operation)?.action;
      return permission !== undefined && (permission === null || permissions.can('core.Report', permission)());
    };
  }

  /**
   * A studio string.
   *
   * @param key - The key under `tm.studio`.
   * @param params - Its parameters.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.state.text(key, params);
  }

  /**
   * Collapses or expands a column.
   *
   * @param column - The column.
   * @param collapsed - Whether it collapses.
   */
  protected rail(column: 'fields' | 'definition', collapsed: boolean): void {
    this.state.rails.update((rails) => ({ ...rails, [column]: collapsed }));
  }

  /**
   * Chooses a root: at once when nothing would be lost, else after the user confirms.
   *
   * @param root - The root.
   */
  protected async chooseRoot(root: string | undefined): Promise<void> {
    if (root === undefined || root === this.state.root()) {
      return;
    }
    if (this.state.hasTerms()) {
      const confirmed = await this.#confirm.confirm({
        title: this.text('rootChange.title'),
        message: this.text('rootChange.message'),
        confirmLabel: this.text('rootChange.confirm'),
        destructive: true,
      });
      if (!confirmed) {
        // The select shows the root that stays.
        this.rootSelect()?.value.set(this.state.root() || undefined);
        return;
      }
    }
    this.state.setRoot(root);
  }

  /**
   * Opens the "Add to" menu of a field the user activated, at the focused row.
   *
   * @param node - The field.
   */
  protected openAddTo(node: TmPathNode): void {
    const picker = this.picker();
    if (picker === undefined || !this.state.editable()) {
      return;
    }
    this.#adding.set({ node, text: picker.text(node) });
    // The menu opens at the row the user activated, and gives focus back to it,
    // once the next render has bound the field's targets as its items.
    const row = document.activeElement;
    if (row instanceof HTMLElement && this.#items().length > 0) {
      afterNextRender(() => this.addMenu().open(row, { restoreFocus: row }), { injector: this.#injector });
    }
  }

  /**
   * Adds the field the menu is open for to a target. A field inserted into
   * the filter or the having leaves the focus in that expression's editor,
   * so the author goes on typing there; the menu then closes without giving
   * the focus back to the field's row.
   *
   * @param target - The target.
   */
  #add(target: ɵTmStudioTarget): void {
    const adding = untracked(this.#adding);
    // Spec 0034 §12.5 and spec 0029 §10.4: Filter and Having insert through insertAtCaret, which focuses the editor.
    if (adding !== null && this.state.add(target, adding.node, adding.text, 'menu')) {
      this.addMenu().close({ restoreFocus: false });
    }
  }

  /** The "Add to" menu's items for the field it is open for. */
  #items(): readonly TmMenuItem[] {
    const node = this.#adding()?.node;
    if (node === undefined) {
      return [];
    }
    // A measure, and a summary's sum, counts a field it cannot sum: its label says so.
    const counts = node.kind !== 'value' || (node.type !== 'integer' && node.type !== 'decimal' && node.type !== 'float');
    return this.state.targets(node).map((target) => ({
      id: target,
      label: this.text(`addTo.${counts && (target === 'measures' || target === 'measure' || target === 'sum') ? `${target}Count` : target}`),
      action: () => this.#add(target),
    }));
  }

  /**
   * The first ready frame in edit or create mode.
   *
   * @param restored - Whether the working copy came from a draft.
   */
  #enter(restored: boolean): void {
    const state = this.state;
    const details = state.details;
    if (restored) {
      this.#telemetry.event('tm.studio.draft-restored', {});
    }
    if (state.creating()) {
      // --- Create: ?clone= prefixes the titles once; ?root= preselects the root (the effect above), else the select
      // takes focus ---
      if (!restored && this.clone() !== undefined) {
        details.update((model) => {
          const next = { ...model };
          for (const { slot } of state.slots()) {
            const member = ɵtmSlotName('title', slot);
            const title = model[member];
            if (typeof title === 'string' && title !== '') {
              next[member] = state.text('copyOf', { title });
            }
          }
          return next;
        });
      }
      const root = this.root();
      if (restored || state.root() !== '') {
        // A restored draft's root, or the copy's, is the author's: the query's root of the opening stands aside.
        this.#rootTaken = root;
      }
      // Spec 0034 §12.1: with no root to start from, the Root select opens focused, a restored draft's included.
      if (state.root() === '' && (restored || root === undefined || !state.roots().some((option) => option.name === root))) {
        afterNextRender(() => this.rootSelect()?.focus(), { injector: this.#injector });
      }
      return;
    }
    // --- Edit: the create's workspace, handed over on its first save, with its preview held; else one run. The
    // landing's "Report saved." is the host's, which the edit page gives in place of its "Saved" ---
    const id = details.id();
    const tenantId = this.#urls.tenantId();
    const handed = typeof id === 'number' && tenantId !== null ? this.#handoff.take(tenantId, id) : null;
    if (handed !== null) {
      state.splitter.set(handed.splitter);
      state.rails.set(handed.rails);
      state.autoPreview.set(handed.autoPreview);
      state.adoptKindTerms(handed.kindTerms);
      for (const [name, card] of Object.entries(handed.parameterCards)) {
        state.vanished.set(name, card);
      }
      state.reopen(handed.openItem);
      if (handed.preview !== undefined) {
        state.hold(handed.preview);
      }
      return;
    }
    state.refresh();
  }

  /** As the studio leaves: a create that saved hands its workspace to the edit studio its save opens. */
  #leave(): void {
    const state = this.state;
    if (!untracked(state.creating)) {
      return;
    }
    const navigation = this.#router.currentNavigation();
    if (navigation?.extras.state?.['tmSaved'] !== true) {
      return;
    }
    // The save lands on /{t}/reports/{id}/studio.
    const tree = navigation.finalUrl ?? navigation.extractedUrl;
    const segments = tree.root.children['primary']?.segments.map((segment) => segment.path) ?? [];
    const [tenantId, id] = [Number(segments[0]), Number(segments[2])];
    if (segments.length !== 4 || segments[1] !== 'reports' || segments[3] !== 'studio' || !Number.isInteger(tenantId) || !Number.isInteger(id)) {
      return;
    }
    this.#handoff.put(tenantId, id, {
      splitter: untracked(state.splitter),
      rails: untracked(state.rails),
      autoPreview: untracked(state.autoPreview),
      kindTerms: state.kindTerms(),
      parameterCards: Object.fromEntries(state.vanished),
      openItem: state.openItem(),
      preview: untracked(state.result),
    });
  }
}
