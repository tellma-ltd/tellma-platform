// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, resource, untracked, ViewEncapsulation, type InputSignal, type Signal } from '@angular/core';
import { Router, RouterLink, type UrlTree } from '@angular/router';
import {
  TmApi,
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  TmUrls,
  type TmDataType,
  type TmId,
  type TmPathResolution,
  type TmValueDescriptor,
} from '@tellma/core';
import { TmFormats } from '@tellma/core/entity';
import type { TmQueryexConjunct, TmQueryexDiscoverRequest, TmQueryexDiscoverResult, TmQueryexType } from '@tellma/core/expression-editor';
import { TmButton } from '@tellma/core-ui/button';
import { TmChip, TmChipSet } from '@tellma/core-ui/chip';
import { tmStripBidiControls } from '@tellma/core-ui/l10n';

import { injectTmSearch } from './tm-search-context';
import { ɵTM_SEARCH_DRILL_STRINGS_EN } from './tm-search-drill-strings';

// A drill-through list's own part of row 2 (spec 0034 §8.3, §8.4): the
// chips that say what the list is filtered by, then "Open in {plural}", the
// way to the entity's own search page over the same filter and columns,
// for a top-level entity with a search page. From a report, the chips came
// with the drill in the history entry's state, as the report displayed them.
// From a bare link, they
// come from the server's parse of the very filter the list runs, through one
// `queryex/discover` call: each top-level comparison becomes a chip labelled
// by its path's slash label or its expression's text, its value formatted
// as the viewer reads it (a key by its record's display name, or "#{id}"),
// an operator other than `=` leading the value. Verbatim text loses its bidi
// controls and is cut to 80 characters. A path that no chip states, inside
// an `or`, a `not` or an `Exists`, gets a label-only chip after "Filtered
// by". The row loads beside the list, so the search route carries none of
// its code. It leaves while rows are selected and comes back after, so the
// last parse is kept, by the app's API, for the row that comes back.

/** A chip: its label and its value, as displayed. */
export interface ɵTmSearchDrillChip {
  /** The label: a member's column, "Measure", a parameter, a path or an expression. */
  readonly label: string;
  /** The value, as displayed. */
  readonly value: string;
}

/** The last parse each app's API answered, by its root and filter: a row that comes back after a selection asks again for none. */
const parses = new WeakMap<TmApi, { readonly key: string; readonly parse: Promise<TmQueryexDiscoverResult> }>();

/** What the chips show: the stated chips, then the paths no chip states. */
interface TmChipsView {
  /** The chips, label and value. */
  readonly chips: readonly ɵTmSearchDrillChip[];
  /** The labels of the paths no chip states. */
  readonly leftovers: readonly string[];
}

/**
 * The drill's own chips, from the history entry's drill state: each a label
 * and a value, without bidi controls.
 *
 * @param state - The history entry's state.
 * @returns The chips; `null` when the entry carries none of that shape, as a bare link's does not.
 */
function statedChips(state: unknown): readonly ɵTmSearchDrillChip[] | null {
  // The entry's `tmDrill` (spec 0034 §8.2).
  const chips = (state as { readonly tmDrill?: { readonly chips?: unknown } } | null)?.tmDrill?.chips;
  const valid =
    Array.isArray(chips) &&
    chips.every((chip: unknown) => typeof (chip as ɵTmSearchDrillChip | null)?.label === 'string' && typeof (chip as ɵTmSearchDrillChip | null)?.value === 'string');
  return valid ? (chips as readonly ɵTmSearchDrillChip[]).map((chip) => ({ label: tmStripBidiControls(chip.label), value: tmStripBidiControls(chip.value) })) : null;
}

/** The most characters a verbatim text shows before it is cut. */
const MAX_VERBATIM = 80;

/** The signs that lead a value compared otherwise than by `=`. */
const SIGNS: Readonly<Record<string, string>> = { '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };

/** The data type a compared expression's value formats as. */
const TYPES: Readonly<Partial<Record<TmQueryexType, TmDataType>>> = {
  Bool: 'bool',
  Numeric: 'decimal',
  Date: 'date',
  DateTime: 'datetime',
  DateTimeOffset: 'instant',
};

/**
 * Verbatim text as a chip shows it: without bidi controls, cut to 80
 * characters with an ellipsis.
 *
 * @param text - The text.
 * @returns The text to show.
 */
export function ɵtmSearchDrillVerbatim(text: string): string {
  const characters = [...tmStripBidiControls(text)];
  return characters.length > MAX_VERBATIM ? `${characters.slice(0, MAX_VERBATIM - 1).join('')}…` : characters.join('');
}

/**
 * A drill-through list's part of row 2: its chips, the drill's own or the
 * server's parse of the list's filter, and "Open in {plural}". Internal: the
 * search host renders it in list mode.
 */
@Component({
  selector: 'tm-search-drill-row',
  imports: [RouterLink, TmButton, TmChip, TmChipSet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-search-drill-row', 'data-tm-drill-row': '' },
  template: `
    @let shown = view();
    <!-- The stated chips: each its label and its value, each in its own direction -->
    @if (shown.chips.length > 0) {
      <tm-chip-set [ariaLabel]="filteredByText()">
        @for (chip of shown.chips; track $index) {
          <tm-chip [label]="chip.label + ': ' + chip.value">
            <bdi>{{ chip.label }}</bdi>: <bdi>{{ chip.value }}</bdi>
          </tm-chip>
        }
      </tm-chip-set>
    }
    <!-- The paths no chip states, after "Filtered by" -->
    @if (shown.leftovers.length > 0) {
      <span class="tm-search-drill-row__lead">{{ filteredByText() }}</span>
      <tm-chip-set [ariaLabel]="filteredByText()">
        @for (label of shown.leftovers; track $index) {
          <tm-chip [label]="label" />
        }
      </tm-chip-set>
    }
    <!-- The way to the entity's own search page, over the same filter and columns -->
    @if (openIn(); as link) {
      <a tmButton variant="ghost" data-tm-open-in [routerLink]="link.url">{{ link.label }}</a>
    }
  `,
  styles: `
    /* Nothing to show takes no room in the toolbar. */
    .tm-search-drill-row:empty {
      display: none;
    }

    .tm-search-drill-row {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      align-items: center;
      min-inline-size: 0;
    }

    .tm-search-drill-row__lead {
      color: var(--color-text-muted);
      font-size: var(--font-size-sm);
    }
  `,
})
export class ɵTmSearchDrillRow {
  /** The list's filter, as the link carries it; `null` or absent for none. */
  readonly filter: InputSignal<string | null | undefined> = input.required<string | null | undefined>();

  /** The search page it sits on. */
  readonly #search = injectTmSearch();
  readonly #api = inject(TmApi);
  readonly #router = inject(Router);
  readonly #urls = inject(TmUrls);
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #formats = inject(TmFormats);
  readonly #localization = inject(TmLocalization);
  readonly #location = inject(Location);

  /**
   * The drill's own chips, from the history entry that opened the list's
   * filter; `null` for a bare link, which asks the server. The list's own
   * address writes keep the entry's state, so only another filter reads it
   * again.
   */
  readonly #stated: Signal<readonly ɵTmSearchDrillChip[] | null> = computed(() => {
    this.filter();
    return statedChips(this.#location.getState());
  });

  /** "Filtered by". */
  protected readonly filteredByText: Signal<string>;

  /** The list's root entity. */
  readonly #entity = this.#search.descriptor.name;

  /**
   * "Open in {plural}": for a top-level entity with a search page, its
   * search page over the same filter and columns; `null` otherwise.
   */
  protected readonly openIn: Signal<{ readonly url: UrlTree; readonly label: string } | null> = computed(() => {
    const summary = this.#entities.summary(this.#entity);
    if (summary?.kind !== 'stack') {
      return null;
    }
    const filter = this.filter();
    const url = this.#urls.search(summary.name, { ...(filter && { filter }), cols: this.#search.query().cols });
    return { url: this.#router.parseUrl(url), label: this.#localization.ɵtext('tm.searchDrill.openIn', { plural: this.#entities.label(summary.name, true)() })() };
  });

  /** The server's parse of a bare link's filter: its top-level comparisons and its paths. */
  readonly #discovered = resource({
    params: () => {
      const filter = this.filter();
      return this.#stated() === null && filter ? { root: this.#entity, filters: [filter], conjuncts: true } : undefined;
    },
    loader: ({ params }) => {
      const api = this.#api;
      const key = `${params.root}
${params.filters[0]}`;
      const last = parses.get(api);
      if (last?.key === key) {
        return last.parse;
      }
      // Never aborted with the row: the parse it started is kept for the row that comes back.
      const parse = api.read<TmQueryexDiscoverResult>('queryex/discover', params satisfies TmQueryexDiscoverRequest, { signal: new AbortController().signal });
      parses.set(api, { key, parse });
      parse.catch(() => {
        // A failed parse is asked for again.
        if (parses.get(api)?.parse === parse) {
          parses.delete(api);
        }
      });
      return parse;
    },
  });

  /** What the chips show; nothing while the parse is pending or failed, when the list's own states speak. */
  protected readonly view: Signal<TmChipsView> = computed(() => {
    const stated = this.#stated();
    if (stated !== null) {
      return { chips: stated, leftovers: [] };
    }
    if (!this.#discovered.hasValue()) {
      return { chips: [], leftovers: [] };
    }
    const result = this.#discovered.value();
    const conjuncts = result.conjuncts ?? [];
    const chips = conjuncts.map((conjunct) => this.#chipOf(conjunct));

    // --- The paths no conjunct states, once each, by their labels ---
    const covered = (key: string): boolean =>
      conjuncts.some((conjunct) => conjunct.path === key || (conjunct.expression !== undefined && new RegExp(`(?<![\\w.])${key.replace(/\./g, '\\.')}(?![\\w])`).test(conjunct.expression)));
    const leftovers = [
      ...new Set(
        result.paths
          .map((use) => use.segments.join('.'))
          .filter((key) => key !== '' && !covered(key))
          .map((key) => this.#resolve(key)?.label() ?? key.split('.').join(' / ')),
      ),
    ];
    return { chips, leftovers };
  });

  /** Registers the row's strings, which ship with it. */
  constructor() {
    this.#localization.ɵregisterStrings('searchDrill', ɵTM_SEARCH_DRILL_STRINGS_EN);
    this.filteredByText = this.#localization.ɵtext('tm.searchDrill.filteredBy');
  }

  /**
   * A conjunct as a chip: its path's slash label or its expression, and its
   * value as the viewer reads it, led by its operator when that is not `=`.
   *
   * @param conjunct - The comparison.
   * @returns The chip.
   */
  #chipOf(conjunct: TmQueryexConjunct): ɵTmSearchDrillChip {
    // --- An expression: its text, and the value as its type formats ---
    if (conjunct.path === undefined) {
      const type = TYPES[conjunct.type] ?? 'string';
      return { label: ɵtmSearchDrillVerbatim(conjunct.expression ?? ''), value: this.#lead(conjunct, this.#valueText(conjunct, { type, nullable: true })) };
    }

    // --- A path: a key names its record, by the navigation that reaches it ---
    const resolution = this.#resolve(conjunct.path);
    const property = resolution?.end.kind === 'value' ? resolution.end.property : undefined;
    const target = resolution === null || property === undefined ? undefined : this.#targetOf(resolution, property.name, property.foreignKeyOf);
    const segments = conjunct.path.split('.');
    // The navigation the key belongs to: a foreign key's own, else the path's last navigation.
    const navigation = property?.foreignKeyOf !== undefined ? [...segments.slice(0, -1), property.foreignKeyOf].join('.') : segments.slice(0, -1).join('.');
    const label = (target !== undefined && navigation !== '' ? this.#resolve(navigation)?.label() : undefined) ?? resolution?.label() ?? segments.join(' / ');
    if (conjunct.op === 'descendantOf') {
      const name = this.#valueText(conjunct, { type: 'integer', nullable: true, ...(target !== undefined && { target }) });
      return { label, value: this.#localization.ɵtext('tm.searchDrill.andBelow', { name })() };
    }
    const descriptor: TmValueDescriptor =
      property === undefined
        ? { type: TYPES[conjunct.type] ?? 'string', nullable: true }
        : target !== undefined
          ? { type: 'integer', nullable: true, target }
          : property;
    return { label, value: this.#lead(conjunct, this.#valueText(conjunct, descriptor)) };
  }

  /**
   * The entity a key identifies: the entity's own key's, or a foreign key's
   * target; `undefined` for any other property.
   *
   * @param resolution - The path's resolution.
   * @param name - The property's name.
   * @param foreignKeyOf - The navigation it is the foreign key of.
   * @returns The entity's name.
   */
  #targetOf(resolution: TmPathResolution, name: string, foreignKeyOf: string | undefined): string | undefined {
    const entity = this.#entities.get(resolution.entity);
    if (foreignKeyOf !== undefined) {
      return entity.navigation(foreignKeyOf)?.target;
    }
    return entity.key.property === name ? entity.name : undefined;
  }

  /**
   * A conjunct's value as the viewer reads it: "(None)" for null, a key as
   * its record's display name or "#{id}", verbatim text cut, and anything
   * else in the viewer's calendar and locale.
   *
   * @param conjunct - The comparison.
   * @param descriptor - The value's type facts.
   * @returns The text.
   */
  #valueText(conjunct: TmQueryexConjunct, descriptor: TmValueDescriptor): string {
    const value = conjunct.value;
    if (value === null || value === undefined) {
      return this.#localization.ɵtext('tm.searchDrill.none')();
    }
    if (descriptor.target !== undefined && (typeof value === 'number' || typeof value === 'string')) {
      const id = value as TmId;
      const name = this.#names.label(descriptor.target, id)();
      if (name === null) {
        // The viewer's own Read decides whether it ever arrives.
        untracked(() => this.#names.resolve(descriptor.target!, [id]));
      }
      return name ?? `#${String(value)}`;
    }
    if (descriptor.type === 'string' || descriptor.type === 'guid') {
      return ɵtmSearchDrillVerbatim(String(value));
    }
    return this.#formats.text(value, descriptor);
  }

  /**
   * A value led by its operator, when that is not `=`.
   *
   * @param conjunct - The comparison.
   * @param text - The value's text.
   * @returns The text, led by the operator's sign.
   */
  #lead(conjunct: TmQueryexConjunct, text: string): string {
    const sign = SIGNS[conjunct.op];
    return sign === undefined ? text : `${sign} ${text}`;
  }

  /**
   * A path read from the list's root; `null` when it does not resolve or
   * the entity model is not loaded.
   *
   * @param key - The path.
   * @returns The resolution.
   */
  #resolve(key: string): TmPathResolution | null {
    try {
      return this.#entities.resolve(this.#entity, key);
    } catch {
      return null;
    }
  }
}
