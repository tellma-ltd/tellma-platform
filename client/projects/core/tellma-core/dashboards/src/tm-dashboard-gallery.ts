// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  Injector,
  resource,
  signal,
  ViewEncapsulation,
  type Signal,
} from '@angular/core';
import {
  TM_APP_DECLARATIONS,
  TmApi,
  TmEntities,
  TmLocalization,
  TmPermissions,
  tmRowsToObjects,
  type TmJsonObject,
  type TmQueryRowSet,
  type TmReportDocument,
  type TmReportKind,
  type TmReportRef,
  type TmWidgetDefinition,
  type TmWidgetReportSummary,
} from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmModalRef } from '@tellma/core-ui/modal';
import { TmSearch } from '@tellma/core-ui/search-input';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { ɵtmDashboardEditorStrings } from './tm-dashboard-editor-strings';

// The gallery (spec 0035 §13.4), a chunk of its own the editor opens in a
// modal: a segmented choice of two lists. Reports holds two labelled groups,
// never merged: the built-in reports whose securable the user holds, by
// title, and a search over the saved reports the user reads. Other holds the
// registered widget types the user may show. Choosing a saved report reads
// its definition first, so the editor knows its parameters.

/** The widget the user chose in the gallery. */
export interface TmGalleryChoice {
  /** The widget type's key. */
  readonly type: string;
  /** A report widget's report. */
  readonly report?: TmReportRef;
  /** A saved report's summary, with the parameters its definition declares. */
  readonly summary?: TmWidgetReportSummary;
}

/** One entry of a list. */
interface TmGalleryEntry {
  /** The entry's identity in its list. */
  readonly id: string;
  /** Its title. */
  readonly title: string;
  /** Its description, if any. */
  readonly description: string | null;
  /** Its icon. */
  readonly icon: string;
  /** What choosing it adds. */
  readonly choice: TmGalleryChoice;
}

/** How many saved reports one search shows. */
const TAKE = 50;

/**
 * A stored report as the gallery found it, with the parameters its
 * definition declares, as the editor resolves a new tile's report.
 *
 * @param row - The report's row, as `reports/get` returns it.
 * @returns The summary.
 */
function summaryOf(row: TmJsonObject): TmWidgetReportSummary {
  const definition = row['definitionJson'];
  let document: TmReportDocument | undefined;
  try {
    document = typeof definition === 'string' ? (JSON.parse(definition) as TmReportDocument) : undefined;
  } catch {
    document = undefined;
  }
  const text = (name: string): string | null => (typeof row[name] === 'string' ? row[name] : null);
  return {
    id: Number(row['id']),
    title: text('title') ?? '',
    title2: text('title2'),
    title3: text('title3'),
    kind: (text('kind') ?? 'List') as TmReportKind,
    root: text('root') ?? '',
    parameters: document?.parameters ?? [],
    isActive: row['isActive'] !== false,
    readable: true,
  };
}

/**
 * The dashboard editor's gallery of widgets to add. Internal: the editor
 * opens it in a modal, which closes with the chosen widget.
 */
@Component({
  selector: 'tm-dashboard-gallery',
  imports: [NgTemplateOutlet, TmButton, TmEmptyState, TmIcon, TmSearch, TmSegment, TmSegmented, TmSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-dashboard-gallery' },
  template: `
    <!-- The two lists' switch -->
    <tm-segmented class="tm-dashboard-gallery__kinds" [ariaLabel]="text('gallery.kinds')" [(value)]="kind">
      <tm-segment value="reports" [label]="text('gallery.reports')" />
      <tm-segment value="other" [label]="text('gallery.other')" />
    </tm-segmented>

    @if (kind() === 'reports') {
      <!-- Built-in: the coded reports the user may run, by title -->
      <section class="tm-dashboard-gallery__group" data-group="built-in" aria-labelledby="tm-dashboard-gallery-built-in">
        <h3 id="tm-dashboard-gallery-built-in" class="tm-dashboard-gallery__heading">{{ text('gallery.builtIn') }}</h3>
        <ng-container *ngTemplateOutlet="list; context: { $implicit: builtIn(), empty: text('gallery.noBuiltIn') }" />
      </section>

      <!-- Saved reports: a search over the stored reports the user reads -->
      <section class="tm-dashboard-gallery__group" data-group="saved" aria-labelledby="tm-dashboard-gallery-saved">
        <h3 id="tm-dashboard-gallery-saved" class="tm-dashboard-gallery__heading">{{ text('gallery.saved') }}</h3>
        <input tmSearch class="tm-dashboard-gallery__search" [attr.aria-label]="text('gallery.search')" [placeholder]="text('gallery.search')" (search)="search.set($event)" />
        @if (saved.isLoading()) {
          <tm-skeleton shape="line" [lines]="3" />
        } @else if (saved.error()) {
          <tm-empty-state size="panel" icon="wifi-off" [heading]="text('gallery.failed')">
            <button tmButton tmEmptyStateActions type="button" (click)="saved.reload()">{{ retry() }}</button>
          </tm-empty-state>
        } @else {
          <ng-container *ngTemplateOutlet="list; context: { $implicit: savedEntries(), empty: text('gallery.noSaved') }" />
        }
      </section>
    } @else {
      <!-- Other: the widget types the user may show -->
      <section class="tm-dashboard-gallery__group" data-group="other" [attr.aria-label]="text('gallery.other')">
        <ng-container *ngTemplateOutlet="list; context: { $implicit: others(), empty: text('gallery.noOther') }" />
      </section>
    }

    <!-- A list of entries, each a button that adds its widget; its empty line when it has none -->
    <ng-template #list let-entries let-empty="empty">
      @if (entries.length === 0) {
        <p class="tm-dashboard-gallery__empty">{{ empty }}</p>
      } @else {
        <ul class="tm-dashboard-gallery__list">
          @for (entry of entries; track entry.id) {
            <li>
              <button type="button" class="tm-dashboard-gallery__entry" [disabled]="choosing() !== null" [attr.aria-busy]="choosing() === entry.id ? 'true' : null" (click)="choose(entry)">
                <tm-icon [name]="entry.icon" />
                <span class="tm-dashboard-gallery__texts">
                  <span class="tm-dashboard-gallery__title">{{ entry.title }}</span>
                  @if (entry.description) {
                    <span class="tm-dashboard-gallery__description">{{ entry.description }}</span>
                  }
                </span>
              </button>
            </li>
          }
        </ul>
      }
    </ng-template>
  `,
  styles: `
    .tm-dashboard-gallery {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .tm-dashboard-gallery__kinds {
      align-self: start;
    }
    .tm-dashboard-gallery__group {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .tm-dashboard-gallery__heading {
      margin: 0;
      color: var(--text-strong);
      font-size: var(--text-sm);
      font-weight: var(--weight-semibold);
    }
    .tm-dashboard-gallery__list {
      display: flex;
      flex-direction: column;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .tm-dashboard-gallery__entry {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      inline-size: 100%;
      padding: var(--space-2);
      color: var(--text-primary);
      text-align: start;
      background: transparent;
      border: none;
      border-radius: var(--card-radius);
      cursor: pointer;
    }
    .tm-dashboard-gallery__entry:hover {
      background: var(--surface-subtle);
    }
    .tm-dashboard-gallery__entry:focus-visible {
      outline: var(--focus-ring-width) solid var(--focus-ring-color);
      outline-offset: calc(-1 * var(--focus-ring-width));
    }
    .tm-dashboard-gallery__texts {
      display: flex;
      flex-direction: column;
      min-inline-size: 0;
    }
    .tm-dashboard-gallery__description,
    .tm-dashboard-gallery__empty {
      color: var(--text-secondary);
      font-size: var(--text-xs);
    }
    .tm-dashboard-gallery__empty {
      margin: 0;
    }
  `,
})
export class ɵTmDashboardGallery {
  readonly #l10n: TmLocalization = ɵtmDashboardEditorStrings(inject(Injector));
  readonly #declarations = inject(TM_APP_DECLARATIONS);
  readonly #permissions = inject(TmPermissions);
  readonly #api = inject(TmApi);
  readonly #entities = inject(TmEntities);
  readonly #ref = inject<TmModalRef<TmGalleryChoice>>(TmModalRef);

  /** Ends a saved report's read when the gallery closes first. */
  readonly #abort = ((controller: AbortController): AbortController => {
    inject(DestroyRef).onDestroy(() => controller.abort());
    return controller;
  })(new AbortController());

  /** The list shown. */
  protected readonly kind = signal<'reports' | 'other'>('reports');

  /** The saved reports' search text. */
  protected readonly search = signal('');

  /** The entry being read before it is added; `null` when none is. */
  protected readonly choosing = signal<string | null>(null);

  /** "Try again". */
  protected readonly retry = this.#l10n.ɵtext('tm.errors.retry');

  /** Built-in: the coded reports whose securable passes, by title. */
  protected readonly builtIn: Signal<readonly TmGalleryEntry[]> = computed(() =>
    this.#declarations.reports
      .filter((report) => this.#permissions.can(report.securable[0], report.securable[1])())
      .map((report) => ({
        id: `key:${report.key}`,
        title: this.#l10n.ɵtext(report.titleKey)(),
        description: report.descriptionKey === undefined ? null : this.#l10n.ɵtext(report.descriptionKey)(),
        icon: 'chart-column',
        choice: { type: 'core.report', report: { key: report.key } },
      }))
      .sort((a, b) => a.title.localeCompare(b.title)),
  );

  /** The saved reports that match the search, by title. */
  protected readonly saved = resource({
    params: () => ({ search: this.search().trim() }),
    loader: async ({ params, abortSignal }) => {
      await this.#entities.load();
      const body = { select: 'Id,Title,Title2,Title3', ...(params.search !== '' && { search: params.search }), orderBy: 'Title', take: TAKE };
      const page = await this.#api.read<{ readonly rows: TmQueryRowSet }>('reports/query', body, { signal: abortSignal });
      return tmRowsToObjects(this.#entities.get('core.Report'), page.rows);
    },
  });

  /** The saved reports' entries, titled in the active content slot. */
  protected readonly savedEntries: Signal<readonly TmGalleryEntry[]> = computed(() => {
    const slot = this.#l10n.contentSlot();
    return (this.saved.hasValue() ? this.saved.value() : []).map((row) => {
      const id = Number(row['id']);
      const own = row[slot === 1 ? 'title' : `title${String(slot)}`];
      return {
        id: `id:${String(id)}`,
        title: (typeof own === 'string' && own.trim() !== '' ? own : String(row['title'] ?? '')).trim(),
        description: null,
        icon: 'chart-column',
        choice: { type: 'core.report', report: { id } },
      };
    });
  });

  /** Other: the registered types other than the report widget, whose permission passes. */
  protected readonly others: Signal<readonly TmGalleryEntry[]> = computed(() =>
    this.#declarations.widgets
      .map((declaration) => declaration as typeof declaration & Partial<TmWidgetDefinition>)
      .filter((declaration) => declaration.key !== 'core.report' && declaration.component !== undefined)
      .filter((declaration) => declaration.requires === undefined || this.#permissions.can(declaration.requires[0], declaration.requires[1])())
      .map((declaration) => ({
        id: `type:${declaration.key}`,
        title: declaration.labelKey === undefined ? declaration.key : this.#l10n.ɵtext(declaration.labelKey)(),
        description: declaration.descriptionKey === undefined ? null : this.#l10n.ɵtext(declaration.descriptionKey)(),
        icon: declaration.icon ?? 'layout-dashboard',
        choice: { type: declaration.key },
      }))
      .sort((a, b) => a.title.localeCompare(b.title)),
  );

  /**
   * A string under `tm.dashboardEditor`.
   *
   * @param key - Its key.
   * @returns The text.
   */
  protected text(key: string): string {
    return this.#l10n.ɵtext(`tm.dashboardEditor.${key}`)();
  }

  /**
   * Adds an entry's widget: a saved report's definition is read first, for
   * its parameters; a failed read adds it without them.
   *
   * @param entry - The entry.
   */
  protected async choose(entry: TmGalleryEntry): Promise<void> {
    const ref = entry.choice.report;
    if (ref === undefined || !('id' in ref)) {
      this.#ref.close(entry.choice);
      return;
    }
    this.choosing.set(entry.id);
    try {
      const read = await this.#api.read<{ readonly entities: readonly TmJsonObject[] }>('reports/get', { id: ref.id }, { signal: this.#abort.signal });
      const row = read.entities[0];
      this.#ref.close(row === undefined ? entry.choice : { ...entry.choice, summary: summaryOf(row) });
    } catch {
      this.#ref.close(entry.choice);
    }
  }
}
