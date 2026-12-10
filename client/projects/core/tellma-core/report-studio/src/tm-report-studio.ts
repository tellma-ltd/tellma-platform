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
import { TmEntities, TmLaunchCache, TmPermissions, TmTelemetry, TmUrls } from '@tellma/core';
import { TmEntityActions } from '@tellma/core/entity';
import { type TmPathNode, TmPathPicker } from '@tellma/core/path-picker';
import { TmBreakpoints } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmConfirm } from '@tellma/core-ui/confirm';
import { TmIcon, type TmIconSource } from '@tellma/core-ui/icon';
import { TmMenu, type TmMenuItem } from '@tellma/core-ui/menu';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSplitter, TmSplitterPane } from '@tellma/core-ui/splitter';
import PanelLeftClose from 'lucide/dist/esm/icons/panel-left-close.mjs';
import PanelLeftOpen from 'lucide/dist/esm/icons/panel-left-open.mjs';
import Share2 from 'lucide/dist/esm/icons/share-2.mjs';

import { ɵTmReportStudioHandoff } from './tm-report-studio-handoff';
import { TmStudioDefinition } from './tm-studio-definition';
import { TmStudioPreview } from './tm-studio-preview';
import { ɵTmStudioState } from './tm-studio-state';
import type { ɵTmStudioTarget } from './tm-studio-model';

/** The operations the stored reports' Share stands for. */
type TmShareOperation = 'action:share' | 'action:publish';

// The report studio (spec 0034 §12): the details host's body in both modes,
// as create mode's hatch and as the edit page's layout. A dark panel at the
// inline start holds the fields column (the Root select and the path
// picker) and the definition column (the report type and the sections);
// a splitter parts it from the preview. Below `md` a toggle shows one or
// the other. The studio writes the host's working copy on every change, so
// Save, Cancel, the draft and the leave guard are the host's; on the edit
// page it re-enters edit mode on entry and after each save and cancel.
// Share is a button of the studio's top row while the user may share: spec
// 0034 §13 makes it the studio.share page action, but the details header
// draws a page's primary actions in view mode only, and the edit page is
// always in edit mode.

// Spec 0034 §12.2: the panel's default width.
/** The splitter's panel width by default, at `xl` and below. */
const PANEL = { xl: 560, below: 500 } as const;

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
 *   Every drop has a path that does not drag: Enter or a double-click on a
 *   field opens an "Add to" menu of the report type's targets, and the term
 *   lists reorder by keyboard. The splitter is a focusable separator.
 *   Adding a field is announced politely. A standard report's panel is
 *   inert, with a notice that says why.
 */
@Component({
  selector: 'tm-report-studio',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    TmButton,
    TmIcon,
    TmMenu,
    TmOption,
    TmPathPicker,
    TmSegment,
    TmSegmented,
    TmSelect,
    TmSplitter,
    TmSplitterPane,
    TmStudioDefinition,
    TmStudioPreview,
  ],
  providers: [ɵTmStudioState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-report-studio' },
  template: `
    <!-- The top row: below md, the Definition / Preview toggle; a standard report's notice, with Save a copy when the user may
    create; Share on the edit page while the user's grants and the record leave share or publish open. -->
    @if (!wide() || state.readOnly() || shareShown()) {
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
        @if (shareShown()) {
          <!-- A read-only or frozen tenant disables it with its reason, as on the report page. -->
          <button type="button" tmButton size="sm" class="tm-report-studio__share" [disabledReason]="shareReason()" (click)="share()">
            <tm-icon [svg]="shareGlyph" />
            {{ text('share') }}
          </button>
        }
      </div>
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
        <section tmSplitterPane="start" class="tm-report-studio__panel" data-theme="dark" [inert]="state.readOnly()">
          <ng-container [ngTemplateOutlet]="panel" />
        </section>
        <section tmSplitterPane="end" class="tm-report-studio__preview" [attr.aria-label]="text('preview')">
          @defer (on immediate) {
            <tm-studio-preview />
          }
        </section>
      </tm-splitter>
    } @else if (state.view() === 'definition') {
      <section class="tm-report-studio__panel tm-report-studio__panel--alone" data-theme="dark" [inert]="state.readOnly()">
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
        <button type="button" class="tm-report-studio__rail" data-column="fields" aria-expanded="false" [attr.aria-label]="text('showFields')" (click)="rail('fields', false)">
          <tm-icon [svg]="openGlyph" />
          <span class="tm-report-studio__rail-label">{{ text('fields') }}</span>
        </button>
      } @else {
        <div class="tm-report-studio__fields" role="region" [attr.aria-labelledby]="fieldsId">
          <div class="tm-report-studio__head">
            <h2 class="tm-report-studio__heading" [id]="fieldsId">{{ text('fields') }}</h2>
            <button type="button" tmButton variant="ghost" size="sm" data-column="fields" aria-expanded="true" [attr.aria-label]="text('hideFields')" (click)="rail('fields', true)">
              <tm-icon [svg]="closeGlyph" />
            </button>
          </div>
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
              <tm-option [value]="option.name" [label]="option.label">{{ option.label }}</tm-option>
            }
          </tm-select>
          <!-- The fields: dragged into a target, or added by Enter or a double-click through the "Add to" menu. -->
          @if (state.root(); as root) {
            <tm-path-picker
              #picker
              class="tm-report-studio__picker"
              size="sm"
              [root]="root"
              mode="fields"
              draggable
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
        <button type="button" class="tm-report-studio__rail" data-column="definition" aria-expanded="false" [attr.aria-label]="text('showDefinition')" (click)="rail('definition', false)">
          <tm-icon [svg]="openGlyph" />
          <span class="tm-report-studio__rail-label">{{ text('definition') }}</span>
        </button>
      } @else {
        <div class="tm-report-studio__definition" role="region" [attr.aria-labelledby]="definitionId">
          <div class="tm-report-studio__head">
            <h2 class="tm-report-studio__heading" [id]="definitionId">{{ text('definition') }}</h2>
            <button type="button" tmButton variant="ghost" size="sm" data-column="definition" aria-expanded="true" [attr.aria-label]="text('hideDefinition')" (click)="rail('definition', true)">
              <tm-icon [svg]="closeGlyph" />
            </button>
          </div>
          @defer (on immediate) {
            <tm-studio-definition />
          }
        </div>
      }
    </ng-template>

    <!-- The "Add to" menu of a field: the report type's targets that take it. -->
    <tm-menu #addTo [items]="addItems()" [aria-label]="addLabel()" />
  `,
  styles: `
    /* The studio fills the details host's body region: the top row, then the split. */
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
      margin-inline-start: var(--space-1);
    }

    .tm-report-studio__share {
      margin-inline-start: auto;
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
  readonly #permissions = inject(TmPermissions);
  readonly #entities = inject(TmEntities);
  readonly #launch = inject(TmLaunchCache);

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

  /** The glyph on Share. */
  protected readonly shareGlyph = Share2;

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

  /** Whether Share shows: on the edit page of a ready report whose grants and record leave share or publish open. */
  protected readonly shareShown = computed(
    () => !this.state.creating() && this.state.details.status() === 'ready' && (this.#granted('action:share') || this.#granted('action:publish')),
  );

  /** Why Share is unavailable, such as a read-only tenant; `null` when it is available. */
  protected readonly shareReason = computed(() =>
    this.#permissions.disabledReason('core.Report', this.#granted('action:share') ? 'action:share' : 'action:publish')(),
  );

  /** The field whose "Add to" menu is open, with its Queryex text. */
  readonly #adding = signal<{ readonly node: TmPathNode; readonly text: string } | null>(null);

  /** The "Add to" menu's items. */
  protected readonly addItems = computed<readonly TmMenuItem[]>(() => this.#items());

  /** The "Add to" menu's name. */
  protected readonly addLabel = computed(() => this.text('addTo.title', { field: this.#adding()?.node.pathLabel() ?? '' }));

  /** Sets the studio up: the entry, the edit page's automatic edit mode and the handoff. */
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
    let entered = false;
    effect(() => {
      const mode = details.mode();
      if (entered || details.status() !== 'ready' || (mode === 'view' && details.can.edit())) {
        return;
      }
      entered = true;
      untracked(() => this.#enter(details.dirty()));
    });

    // --- A create's first save hands the workspace to the edit studio it lands on ---
    inject(DestroyRef).onDestroy(() => this.#leave());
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
   * Adds the field the menu is open for to a target.
   *
   * @param target - The target.
   */
  #add(target: ɵTmStudioTarget): void {
    const adding = untracked(this.#adding);
    if (adding !== null) {
      this.state.add(target, adding.node, adding.text, 'menu');
    }
  }

  /**
   * Whether the user holds what an operation of the stored reports needs,
   * whatever the tenant's state, and the record does not refuse it: a
   * read-only or frozen tenant disables Share with its reason rather than
   * hiding it, as on the report page.
   *
   * @param operation - The operation.
   * @returns Whether Share may stand for it.
   */
  #granted(operation: TmShareOperation): boolean {
    if (this.state.details.refused()[operation] !== undefined) {
      return false;
    }
    if (this.#permissions.allows('core.Report', operation)()) {
      return true;
    }
    // Refused: by the tenant's state alone when the user holds the grant itself.
    const state = this.#launch.docs.tenant()?.state;
    if (state !== 'ReadOnly' && state !== 'Frozen') {
      return false;
    }
    const permission = this.#entities.get('core.Report').actions.find((action) => `action:${action.name}` === operation)?.action;
    return permission !== undefined && (permission === null || this.#permissions.can('core.Report', permission)());
  }

  /** Opens the share dialog of the stored report; a run that changed the grants reads its extras again. */
  protected async share(): Promise<void> {
    const details = this.state.details;
    const id = details.id();
    if (id === null) {
      return;
    }
    const outcome = await this.#injector.get(TmEntityActions).dialog('core.Report', 'share', [id]);
    if (outcome !== null && outcome.kind === 'entities') {
      details.refresh({ quiet: true });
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
      // --- Create: ?clone= prefixes the titles once; ?root= preselects the root, else the select takes focus ---
      if (!restored && this.clone() !== undefined) {
        details.update((model) => {
          const next = { ...model };
          for (const { suffix } of state.slots()) {
            const title = model[`title${suffix}`];
            if (typeof title === 'string' && title !== '') {
              next[`title${suffix}`] = state.text('copyOf', { title });
            }
          }
          return next;
        });
      }
      const root = this.root();
      if (!restored && state.root() === '' && root !== undefined && state.roots().some((option) => option.name === root)) {
        // The query's root is where the new report starts, not an edit: the page stays clean.
        state.setRoot(root, true);
      } else if (state.root() === '') {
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
      parameterCards: {},
      openItem: state.openItem(),
      preview: untracked(state.result),
    });
  }
}
