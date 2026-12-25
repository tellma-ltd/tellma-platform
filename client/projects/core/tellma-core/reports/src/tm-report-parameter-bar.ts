// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  Injector,
  input,
  untracked,
  viewChildren,
  ViewEncapsulation,
  type InputSignal,
  type InputSignalWithTransform,
  type Signal,
  type WritableSignal,
} from '@angular/core';
import { TmDisplayNames, TmLocalization, type TmJson, type TmReportArgs, type TmReportParameter } from '@tellma/core';
import { TmBreakpoints } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import SlidersHorizontal from 'lucide/dist/esm/icons/sliders-horizontal.mjs';

import { ɵtmReportValueOf } from './tm-report-args-url';
import { TM_REPORT_HOST, type TmReportHostMode } from './tm-report-context';
import { ɵTmReportFormat } from './tm-report-format';
import type { ɵTmReportBarSeam } from './tm-report-host';
import { TmReportParameterField, ɵtmReportParameterColumn } from './tm-report-parameter-field';

// The parameter bar (spec 0034 §4.2): one field per parameter the embedding
// page does not bind, wrapping with 12 px gaps and ended by a ghost Reset.
// Below `sm` it is a Parameters button and a one-line summary that open an
// end drawer, whose code loads on first use. A field's commit replaces its
// key (§4.3); Mod+Enter in a field runs the report again. The bar edits any
// source of its shape: a report host, or a dashboard page's parameters
// (spec 0035 §10.3), which also name an unset field's placeholder and may
// ask for the compact layout at every width (§12.4).

/**
 * What a parameter bar edits: a report host, or anything of its shape, such
 * as a dashboard's parameters. Internal.
 */
export interface ɵTmReportBarSource {
  /** How the source shows: `assistant` puts the labels inside the fields. */
  readonly mode: Signal<TmReportHostMode>;
  /** The parameters the bar shows. */
  readonly ɵfields: Signal<readonly TmReportParameter[]>;
  /** The values supplied. */
  readonly args: Signal<TmReportArgs>;
  /** The values a run applied to parameters left to their defaults. */
  readonly ɵeffective: Signal<Readonly<Record<string, TmJson>>>;
  /** The keys, in lower case, whose values a run refused. */
  readonly ɵinvalid: Signal<readonly string[]>;
  /** The bar registered with the source, which asks it to fill in a field. */
  readonly ɵbar: WritableSignal<ɵTmReportBarSeam | null>;
  /** The text an unset field shows; absent, none. */
  readonly ɵplaceholder?: Signal<string>;
  /**
   * Replaces the keys a patch names.
   *
   * @param patch - The values; `null` omits a parameter.
   */
  setArgs(patch: TmReportArgs): void;
  /** Drops every supplied value. */
  ɵreset(): void;
  /** Runs again with the values supplied. */
  run(): void;
}

/**
 * The parameter bar of a report host: its fields, Reset, and below `sm` the
 * Parameters button with its summary. Internal: the host renders it, and the
 * report page places it in its header's band.
 */
@Component({
  selector: 'tm-report-parameter-bar',
  imports: [TmButton, TmIcon, TmReportParameterField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-parameter-bar' },
  template: `
    @if (wide() && !compact()) {
      <!-- The fields, wrapping as the width needs, then Reset -->
      <div class="tm-report-parameter-bar__fields" (keydown)="onKey($event)">
        @for (parameter of fields(); track parameter.key) {
          <tm-report-parameter-field
            [parameter]="parameter"
            [value]="valueOf(parameter)"
            [effective]="effectiveOf(parameter)"
            [error]="errorOf(parameter)"
            [labelInside]="inside()"
            [placeholder]="placeholder()"
            [size]="inside() ? 'sm' : undefined"
            (committed)="commit(parameter, $event)"
          />
        }
        <button tmButton type="button" variant="ghost" class="tm-report-parameter-bar__reset" [disabled]="!supplied()" (click)="reset()">
          {{ resetText() }}
        </button>
      </div>
    } @else {
      <!-- Below sm, or when asked: the Parameters button and the one-line summary, which open the drawer -->
      <div class="tm-report-parameter-bar__compact">
        <button tmButton type="button" variant="secondary" size="sm" (click)="open()">
          <tm-icon name="sliders-horizontal" />
          {{ titleText() }}
        </button>
        <span class="tm-report-parameter-bar__summary">{{ summary() }}</span>
      </div>
    }
  `,
  styles: `
    .tm-report-parameter-bar {
      display: block;
      padding-block-end: var(--space-3);
    }

    .tm-report-parameter-bar__fields {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: var(--space-3);
    }

    /* At least a line of text tall, so an empty summary leaves the row as tall as a filled one: the bar's
       height is the same whatever the summary says, and matches the room the host holds for it. */
    .tm-report-parameter-bar__compact {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: 1lh;
      min-inline-size: 0;
    }

    .tm-report-parameter-bar__summary {
      flex: 1 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      color: var(--text-muted);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `,
})
export class ɵTmReportParameterBar {
  /** The host whose parameters the bar edits, or another source of its shape; by default the host it renders in. */
  readonly host: InputSignal<ɵTmReportBarSource | undefined> = input<ɵTmReportBarSource | undefined>(undefined);

  /** Whether the bar shows the Parameters button and its summary at every width; default `false`. */
  readonly compact: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  readonly #injected = inject(TM_REPORT_HOST, { optional: true });
  readonly #localization = inject(TmLocalization);
  readonly #format = inject(ɵTmReportFormat);
  readonly #names = inject(TmDisplayNames);
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);

  /** The fields on screen. */
  private readonly shownFields = viewChildren(TmReportParameterField);

  /** The host, or the source in its place. */
  readonly #owner: Signal<ɵTmReportBarSource> = computed(() => {
    const host = this.host() ?? this.#injected;
    if (host === null) {
      throw new Error('tm-report-parameter-bar is placed outside a tm-report-host without a host.');
    }
    return host;
  });

  /** Whether the viewport reaches `sm`, where the fields show in the bar. */
  protected readonly wide: Signal<boolean> = inject(TmBreakpoints).atLeast('sm');

  /** The parameters the bar shows: every one the page does not bind. */
  protected readonly fields: Signal<readonly TmReportParameter[]> = computed(() => this.#owner().ɵfields());

  /** Whether the labels sit inside the fields, as in an assistant's answer. */
  protected readonly inside: Signal<boolean> = computed(() => this.#owner().mode() === 'assistant');

  /** The text an unset field shows. */
  protected readonly placeholder: Signal<string> = computed(() => this.#owner().ɵplaceholder?.() ?? '');

  /** Whether anything is supplied, which enables Reset. */
  protected readonly supplied: Signal<boolean> = computed(() => Object.keys(this.#owner().args()).length > 0);

  /** "Reset". */
  protected readonly resetText = this.#localization.ɵtext('tm.report.parameters.reset');
  /** "Parameters". */
  protected readonly titleText = this.#localization.ɵtext('tm.report.parameters.title');
  /** The invalid-value message. */
  readonly #invalidText = this.#localization.ɵtext('tm.report.parameters.invalid');

  /** The one-line summary: each value shown, as its display writes it. */
  protected readonly summary: Signal<string> = computed(() =>
    this.fields()
      .map((parameter) => {
        const value = this.valueOf(parameter) ?? this.effectiveOf(parameter);
        if (value === undefined || value === null || value === '') {
          return null;
        }
        const label = this.#format.parameterLabel(parameter);
        return this.#localization.ɵtext('tm.report.parameters.summary', { label, value: this.#text(parameter, value) })();
      })
      .filter((part) => part !== null)
      .join(' · '),
  );

  /** Registers with the host, which asks it to fill in a field, and fetches the names its summary shows. */
  constructor() {
    // --- The Parameters button's glyph, unless the app registered the name ---
    const registry = inject(TmIconRegistry);
    if (registry.get('sliders-horizontal') === undefined) {
      registry.register({ 'sliders-horizontal': SlidersHorizontal });
    }
    effect((onCleanup) => {
      const host = this.#owner();
      untracked(() => host.ɵbar.set(this));
      onCleanup(() => {
        if (untracked(host.ɵbar) === this) {
          host.ɵbar.set(null);
        }
      });
    });
    // --- An entity's name in the summary: read in the background ---
    effect(() => {
      if (this.wide() && !this.compact()) {
        return;
      }
      for (const parameter of this.fields()) {
        const value = this.valueOf(parameter) ?? this.effectiveOf(parameter);
        if (parameter.entity !== undefined && (typeof value === 'number' || typeof value === 'string') && value !== '') {
          untracked(() => this.#names.resolve(parameter.entity!, [value as number]));
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Methods
  // ---------------------------------------------------------------------------

  /**
   * Brings the user to the first field a run waits for: focuses it in the
   * bar, or opens the drawer below `sm`.
   *
   * @param keys - The keys the run waits for, first first.
   */
  fillIn(keys: readonly string[]): void {
    if (!this.wide() || this.compact()) {
      void this.open(keys);
      return;
    }
    const wanted = keys.map((key) => key.toLowerCase());
    const fields = this.shownFields();
    const field = fields.find((candidate) => wanted.includes(candidate.parameter().key.toLowerCase())) ?? fields[0];
    field?.focus();
  }

  /**
   * The value supplied for a parameter.
   *
   * @param parameter - The parameter.
   * @returns The value; `undefined` while none is supplied.
   */
  protected valueOf(parameter: TmReportParameter): TmJson | undefined {
    return ɵtmReportValueOf(this.#owner().args(), parameter.key);
  }

  /**
   * The run's effective value of a parameter left to its default.
   *
   * @param parameter - The parameter.
   * @returns The value; `undefined` when the run applied none.
   */
  protected effectiveOf(parameter: TmReportParameter): TmJson | undefined {
    return ɵtmReportValueOf(this.#owner().ɵeffective(), parameter.key);
  }

  /**
   * The error a run reported for a parameter's value.
   *
   * @param parameter - The parameter.
   * @returns The message; empty for none.
   */
  protected errorOf(parameter: TmReportParameter): string {
    return this.#owner().ɵinvalid().includes(parameter.key.toLowerCase()) ? this.#invalidText() : '';
  }

  /**
   * Commits a field: its key is replaced, and the report runs or waits.
   *
   * @param parameter - The field's parameter.
   * @param value - The value; `null` omits the parameter.
   */
  protected commit(parameter: TmReportParameter, value: TmJson | null): void {
    this.#owner().setArgs({ [parameter.key]: value });
  }

  /** Drops every supplied value. */
  protected reset(): void {
    this.#owner().ɵreset();
  }

  /**
   * Runs the report again on Mod+Enter, after the field commits what it holds.
   *
   * @param event - The key.
   */
  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      this.#owner().run();
    }
  }

  /**
   * Opens the drawer, whose Apply commits every field at once.
   *
   * @param focus - The keys a run waits for, whose first field takes the focus.
   * @returns A promise that settles once the drawer is open.
   */
  protected async open(focus: readonly string[] = []): Promise<void> {
    const [{ TmModal }, { ɵTmReportParameterDrawer }] = await Promise.all([import('@tellma/core-ui/modal'), import('./tm-report-parameter-drawer')]);
    // A user who left while the drawer loaded gets no drawer over the page they went to.
    if (this.#destroyRef.destroyed) {
      return;
    }
    this.#injector.get(TmModal).open(ɵTmReportParameterDrawer, {
      placement: 'end',
      title: this.titleText(),
      data: { host: this.#owner(), focus },
    });
  }

  /**
   * A value's text in the summary: an entity's name, else its display's text.
   *
   * @param parameter - The parameter.
   * @param value - The value.
   * @returns The text.
   */
  #text(parameter: TmReportParameter, value: TmJson): string {
    if (parameter.entity !== undefined && (typeof value === 'number' || typeof value === 'string')) {
      return this.#names.label(parameter.entity, value as number)() ?? `#${String(value)}`;
    }
    return this.#format.value(ɵtmReportParameterColumn(parameter), value);
  }
}
