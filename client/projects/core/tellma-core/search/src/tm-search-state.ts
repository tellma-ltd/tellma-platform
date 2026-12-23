// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  effect,
  untracked,
  inject,
  InjectionToken,
  Injector,
  input,
  output,
  signal,
  viewChild,
  ViewContainerRef,
  type InputSignal,
  type OutputEmitterRef,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmLocalization, TmTelemetry, type TmApiError, ɵtmChunkFailure, ɵtmRetryInPlace } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';

import type { TmSearchKeys } from './tm-search-keys';
import { ɵTM_SEARCH_PICKER } from './tm-search-picker';

// The results region's states (spec 0030 §5.3): each a `tm-empty-state`,
// or the error view of any other failed read. They render no live region
// of their own: the host says each state once per settled answer, through
// the page's one live region and its pause (§5.2), so typing into an empty
// result is never read out mid-burst, and a state the held answer still
// shows while a read runs is not said again. The error view is said here,
// once its chunk lands, since only the error views know its text. (§5.3
// asks for a polite live region per state; §5.2's single region with its
// pause wins here.)
// The error views load with the first error they present (`/errors` is
// lazy), so a failed read renders them into a slot once their chunk lands,
// and a line with Try again of its own while the chunk cannot load. That Try
// again follows the shared rule for a chunk that failed to load: after a
// module's failure it loads the document again, since the module stays
// failed for the life of its document, or keeps the line and says the app
// is offline while the browser is; after any other failure it reads again.
// A picker's page never loads the document again: it reads again whatever failed.
// The host
// renders the state inside the grid's empty template, so the
// header and its Columns button stay reachable; the copy is
// entity-neutral.

/** What loads the error views: their entry point's module. */
export type TmSearchErrorViewsLoader = () => Promise<typeof import('@tellma/core/errors')>;

/**
 * Loads the error views the results region renders for a failed read. The
 * default loads their lazy entry point; a test provides a loader that fails,
 * as an offline load or a deploy that removed the chunk would.
 */
export const ɵTM_SEARCH_ERROR_VIEWS = new InjectionToken<TmSearchErrorViewsLoader>('TmSearchErrorViews', {
  providedIn: 'root',
  factory: () => () => import('@tellma/core/errors'),
});

/** The Create link a state offers: the URL and the entity's "New customer" label. */
export interface TmSearchStateCreate {
  /** The create page's URL. */
  readonly href: string;
  /** The label. */
  readonly label: string;
}

/** What an empty state's way out clears: the filters, the search text, or the tree, which leaves the rows as a list. */
export type TmSearchStateClear = 'filters' | 'search' | 'tree';

/** A state of the results region, in place of rows. */
export type TmSearchRegionState =
  | {
      /** No rows, and nothing narrows the query: the entity has none yet. */
      readonly kind: 'no-data';
      /** The Create link, when the user may create one. */
      readonly create: TmSearchStateCreate | null;
      /** The key of the message under the heading: the declaration's own, or the generic one. */
      readonly messageKey: string;
    }
  | {
      /** A browse tree with no rows, while the user may read only some of the entity's: those may sit under rows they may not see. */
      readonly kind: 'no-roots';
    }
  | {
      /** No rows the query matches. */
      readonly kind: 'no-matches';
      /** What the way out clears: the filters when any applies, else the search text; `null` for neither. */
      readonly clear: 'filters' | 'search' | null;
    }
  | {
      /** The advanced filter is not valid, or a leaf or a named filter from code is not. */
      readonly kind: 'invalid-filter' | 'invalid-code';
      /** The first diagnostic's message; `null` when the server sent none. */
      readonly message: string | null;
      /** The text the diagnostic points at, shown as code; `null` for none. */
      readonly token: string | null;
    }
  | {
      /** A drill-through list's link has no valid filter. */
      readonly kind: 'invalid-link';
    }
  | {
      /** A column or a filter cannot be calculated for some rows. */
      readonly kind: 'calculation';
      /** Why. */
      readonly reason: 'divide-by-zero' | 'overflow' | 'other';
    }
  | {
      /** Any other failed read, shown as the error table's view of it. */
      readonly kind: 'error';
      /** The read's error. */
      readonly error: TmApiError;
      /** The name of the entity the read was for. */
      readonly entity: string;
    };

/** One state of the search page's results region. Internal to the search host. */
@Component({
  selector: 'tm-search-state',
  imports: [RouterLink, TmButton, TmEmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let shown = state();
    @switch (shown.kind) {
      <!-- Any other failed read: the error view, its Try again re-reading; a line of its own while the error views cannot load. -->
      @case ('error') {
        <ng-container #errorSlot />
        @if (errorViewsMissing()) {
          <p class="tm-search-state__failed">
            {{ text.failed() }}
            <button tmButton size="sm" type="button" (click)="retryMissing()">{{ text.retry() }}</button>
          </p>
        }
      }
      <!-- No rows yet, with the way to add the first one. -->
      @case ('no-data') {
        <tm-empty-state size="panel" icon="inbox" [heading]="text.noData()">
          {{ message(shown.messageKey) }}
          @if (shown.create; as create) {
            <a tmButton tmEmptyStateActions variant="primary" [routerLink]="create.href">{{ create.label }}</a>
          }
        </tm-empty-state>
      }
      <!-- A tree with no root the user may see: the list shows the rows under the hidden ones. Its strings ship with the tree. -->
      @case ('no-roots') {
        <tm-empty-state size="panel" icon="inbox" [heading]="message('tm.searchTree.noRoots')">
          {{ message('tm.searchTree.noRootsMessage') }}
          <button tmButton tmEmptyStateActions type="button" (click)="clear.emit('tree')">{{ message('tm.searchTree.switchToList') }}</button>
        </tm-empty-state>
      }
      <!-- Nothing matches: clear the filters, else the search. -->
      @case ('no-matches') {
        <tm-empty-state size="panel" icon="search-x" [heading]="text.noMatches()">
          {{ text.noMatchesMessage() }}
          @if (shown.clear === 'filters') {
            <button tmButton tmEmptyStateActions type="button" (click)="clear.emit('filters')">{{ text.clearFilters() }}</button>
          } @else if (shown.clear === 'search') {
            <button tmButton tmEmptyStateActions type="button" (click)="clear.emit('search')">{{ text.clearSearch() }}</button>
          }
        </tm-empty-state>
      }
      <!-- A drill-through link whose filter is missing or bad. -->
      @case ('invalid-link') {
        <tm-empty-state size="panel" icon="circle-alert" tone="error" [heading]="text.invalidLink()" />
      }
      <!-- A column or filter that fails for some rows, and why, with Columns over a grid and Edit filter. -->
      @case ('calculation') {
        <tm-empty-state size="panel" icon="circle-alert" tone="error" [heading]="text.calculation()">
          @if (shown.reason === 'divide-by-zero') {
            {{ text.divideByZero() }}
          } @else if (shown.reason === 'overflow') {
            {{ text.overflow() }}
          }
          @if (choosesColumns()) {
            <button tmButton tmEmptyStateActions type="button" data-tm-state-columns (click)="chooseColumns.emit()">{{ text.columns() }}</button>
          }
          @if (editable()) {
            <button tmButton tmEmptyStateActions type="button" (click)="edit.emit()">{{ text.editFilter() }}</button>
          }
        </tm-empty-state>
      }
      <!-- An invalid filter, the user's or code's: the first diagnostic, its token as left-to-right code; the
           user's own expression offers Edit filter, a filter from code does not. -->
      @default {
        @if (shown.kind === 'invalid-filter' || shown.kind === 'invalid-code') {
          <tm-empty-state size="panel" icon="circle-alert" tone="error" [heading]="text.invalidFilter()">
            @if (shown.message) {
              <span class="tm-search-state__message">{{ shown.message }}</span>
            }
            @if (shown.token) {
              <code class="tm-search-state__token" dir="ltr">{{ shown.token }}</code>
            }
            @if (shown.kind === 'invalid-filter' && editable()) {
              <button tmButton tmEmptyStateActions type="button" (click)="edit.emit()">{{ text.editFilter() }}</button>
            }
          </tm-empty-state>
        }
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }

    .tm-search-state__failed {
      margin: 0;
      padding: var(--space-4);
      text-align: center;
    }

    .tm-search-state__token {
      display: inline-block;
      max-inline-size: 100%;
      margin-inline-start: var(--space-1);
      padding-inline: var(--space-1);
      border-radius: var(--radius-sm);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      vertical-align: bottom;
      font-family: var(--font-mono);
      background: var(--surface-sunken);
    }
  `,
})
export class TmSearchState {
  readonly #l10n = inject(TmLocalization);
  readonly #injector = inject(Injector);
  /** Where the error view renders, while an error shows. */
  private readonly errorSlot = viewChild('errorSlot', { read: ViewContainerRef });
  // Whether the error views failed to load, so the state shows its own line.
  readonly #errorViewsMissing = signal(false);
  /** What the error views' load rejected with, which decides what the line's Try again does. */
  #missing: unknown = null;
  /** The picker, when the page is a picker's, which stays open over the page beneath it; `null` otherwise. */
  readonly #picker = inject(ɵTM_SEARCH_PICKER, { optional: true });

  /** The state. */
  readonly state: InputSignal<TmSearchRegionState> = input.required<TmSearchRegionState>();

  /** The page's keys, whose live region says the error view once it loads; `null`, it is silent. */
  readonly speaker: InputSignal<TmSearchKeys | null> = input<TmSearchKeys | null>(null);

  /** Emits when the user asks to clear the filters or the search text, or to leave the tree for the list. */
  readonly clear: OutputEmitterRef<TmSearchStateClear> = output<TmSearchStateClear>();

  /** Emits when the user asks the error view to try again. */
  readonly retry: OutputEmitterRef<void> = output<void>();

  /** Whether the invalid filter's and the calculation's states offer Edit filter: the page has a filter expression to edit. */
  readonly editable: InputSignal<boolean> = input(false);

  /** Emits when the user asks to edit the filter expression. */
  readonly edit: OutputEmitterRef<void> = output<void>();

  /** Whether the calculation's state offers Columns: the rows show as a grid, whose Columns button opens the column editor. */
  readonly choosesColumns: InputSignal<boolean> = input(false);

  /** Emits when the user asks to choose the columns. */
  readonly chooseColumns: OutputEmitterRef<void> = output<void>();

  /** The states' strings, in the active language. */
  protected readonly text = {
    noData: this.#l10n.ɵtext('tm.search.noData'),
    noMatches: this.#l10n.ɵtext('tm.search.noMatches'),
    noMatchesMessage: this.#l10n.ɵtext('tm.search.noMatchesMessage'),
    clearFilters: this.#l10n.ɵtext('tm.search.clearFilters'),
    clearSearch: this.#l10n.ɵtext('tm.search.clearSearch'),
    invalidFilter: this.#l10n.ɵtext('tm.search.invalidFilter'),
    invalidLink: this.#l10n.ɵtext('tm.search.invalidLink'),
    calculation: this.#l10n.ɵtext('tm.search.calculation'),
    divideByZero: this.#l10n.ɵtext('tm.search.divideByZero'),
    overflow: this.#l10n.ɵtext('tm.search.overflow'),
    failed: this.#l10n.ɵtext('tm.search.failed'),
    retry: this.#l10n.ɵtext('tm.errors.retry'),
    editFilter: this.#l10n.ɵtext('tm.search.editFilter'),
    columns: this.#l10n.ɵtext('tm.search.columns'),
  };

  /** Whether the error views failed to load. */
  protected readonly errorViewsMissing = this.#errorViewsMissing.asReadonly();

  /**
   * A message by its key, in the active language: the no-data state's, which
   * an entity's declaration may name, or one of a tree's own.
   *
   * @param key - The message's key.
   * @returns The message.
   */
  protected message(key: string): string {
    return this.#l10n.ɵtext(key)();
  }

  /**
   * The line's Try again, while the error views cannot load: after their
   * module failed to load, loads the document again, or keeps the line and
   * says why it does not; after any other failure, asks the page to read
   * again. A picker's page reads again whatever failed: the page beneath the
   * picker often holds changes that keep the document, and the rows show
   * once a read succeeds, with no need of the error views.
   */
  protected retryMissing(): void {
    // The picker, an object, stands for true.
    if (ɵtmRetryInPlace(this.#injector, this.#missing) || this.#picker) {
      this.retry.emit();
    }
  }

  /** Renders the error view of a failed read once the error views load, and says it. */
  constructor() {
    // --- The error view, from the lazily loaded error views; a line of its own when they fail to load ---
    const telemetry = inject(TmTelemetry);
    const load = inject(ɵTM_SEARCH_ERROR_VIEWS);
    effect((onCleanup) => {
      const slot = this.errorSlot();
      const shown = this.state();
      if (slot === undefined || shown.kind !== 'error') {
        return;
      }
      let live = true;
      onCleanup(() => {
        live = false;
        slot.clear();
        this.#errorViewsMissing.set(false);
      });
      load().then(
        ({ TmErrorPresenter, TmErrorState }) => {
          if (live) {
            const view = slot.injector.get(TmErrorPresenter).describe(shown.error, { kind: 'read', entity: shown.entity, rereads: true });
            const state = slot.createComponent(TmErrorState);
            state.setInput('view', view);
            state.setInput('size', 'panel');
            // The page's live region says it, after the keys pause.
            state.setInput('live', 'off');
            const speaker = untracked(this.speaker);
            if (speaker !== null) {
              speaker.speak(join(view.title(), view.message()));
            }
            state.instance.retry.subscribe(() => this.retry.emit());
          }
        },
        (error: unknown) => {
          // Offline, or after a deploy removed the chunk: say so, and offer Try again. With no update to
          // blame, the recovery reload, a workaround for a Chromium bug (@tellma/core's boot/tm-script-recovery.ts).
          telemetry.error(error, { area: 'tm.search' });
          if (live) {
            this.#missing = error;
            this.#errorViewsMissing.set(true);
            void ɵtmChunkFailure(this.#injector, error, !this.#picker && 'lazy');
          }
        },
      );
    });
  }
}

/**
 * What the live region says for a state: its heading, then its detail;
 * `null` for the error view, which its own text says once it loads.
 *
 * @param l10n - The localization, for the states' strings.
 * @param shown - The state.
 * @returns The message, or `null`.
 */
export function tmSearchStateMessage(l10n: TmLocalization, shown: TmSearchRegionState): string | null {
  const text = (key: string): string => l10n.ɵtext(`tm.search.${key}`)();
  switch (shown.kind) {
    case 'error':
      return null;
    case 'no-data':
      return join(text('noData'), l10n.ɵtext(shown.messageKey)());
    case 'no-roots':
      // This heading is a sentence already.
      return ['noRoots', 'noRootsMessage'].map((key) => l10n.ɵtext(`tm.searchTree.${key}`)()).join(' ');
    case 'no-matches':
      return join(text('noMatches'), text('noMatchesMessage'));
    case 'invalid-link':
      return text('invalidLink');
    case 'calculation':
      return join(text('calculation'), shown.reason === 'divide-by-zero' ? text('divideByZero') : shown.reason === 'overflow' ? text('overflow') : null);
    default:
      return join(text('invalidFilter'), shown.message);
  }
}

/**
 * A state's heading and its detail as one message, the heading ended as a sentence.
 *
 * @param heading - The heading.
 * @param detail - The detail; `null` for none.
 * @returns The message.
 */
function join(heading: string, detail: string | null): string {
  return detail === null || detail === '' ? heading : `${heading}. ${detail}`;
}
