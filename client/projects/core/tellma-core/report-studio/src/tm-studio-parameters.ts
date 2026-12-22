// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  TmEntities,
  TmLocalization,
  type TmReportDisplay,
  type TmReportFormat,
  type TmReportParameter,
} from '@tellma/core';
import { TmExpressionEditor } from '@tellma/core/expression-editor';
import { ɵtmSlotName } from '@tellma/core/private';
import { ɵTM_REPORT_DECIMAL_DISPLAYS, ɵTM_REPORT_GROUPED_DISPLAYS, ɵTM_REPORT_MAX_DECIMALS } from '@tellma/core/reports';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { TmNumber } from '@tellma/core-ui/number';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSwitch } from '@tellma/core-ui/switch';

import { ɵtmStudioDefaultDisplay, ɵTM_STUDIO_CALENDAR_DISPLAYS } from './tm-studio-model';
import { type ɵTmStudioCard, ɵTmStudioState } from './tm-studio-state';

// The parameter cards (spec 0034 §12.4): one per name the expressions
// hold, in order of appearance, each with the type the last check found,
// or a type to pick when the uses leave it open; Required, the labels, the
// default and the display with its format (spec 0033 §4.6); and the entity
// the parameter is compared with, or one to pick for a number.

/** The types a parameter may take. */
const TYPES = ['Numeric', 'String', 'Bool', 'Date', 'DateTime', 'DateTimeOffset', 'Guid'] as const;

// Spec 0033 §4.6: the displays a parameter's type takes.
/** The displays of each type; a number that holds an entity's id takes none. */
const DISPLAYS: Readonly<Partial<Record<string, readonly TmReportDisplay[]>>> = {
  Numeric: ['number', 'integer', 'percent', 'monthName', 'weekdayName', 'enum'],
  String: ['text', 'enum'],
  Bool: ['bool', 'enum'],
  Date: ['date'],
};

/**
 * The studio's parameter cards. Internal.
 */
@Component({
  selector: 'tm-studio-parameters',
  imports: [TmExpressionEditor, TmFormField, TmInput, TmNumber, TmOption, TmSelect, TmSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-parameters' },
  template: `
    @for (card of cards(); track card.name.toLowerCase()) {
      <div class="tm-studio-parameters__card" role="group" [attr.aria-label]="'@' + card.name" [attr.data-parameter]="card.name.toLowerCase()">
        <!-- The key and the type: the check's as a tag, or a pick while the uses leave it open or disagree. -->
        <div class="tm-studio-parameters__head">
          <span class="tm-studio-parameters__key" dir="ltr">&#64;{{ card.name }}</span>
          @if (card.picked) {
            <tm-select
              size="sm"
              data-field="type"
              class="tm-studio-parameters__pick"
              [value]="card.parameter.type ?? none"
              (valueChange)="set(card, { type: $event === none ? undefined : $event })"
              [aria-label]="text('parameters.type')"
              [readonly]="!state.editable()"
            >
              <tm-option [value]="none" [label]="text('parameters.infer')">{{ text('parameters.infer') }}</tm-option>
              @for (type of types; track type) {
                <tm-option [value]="type" [label]="typeName(type)">{{ typeName(type) }}</tm-option>
              }
            </tm-select>
          } @else {
            <span class="tm-studio-parameters__type" data-field="type">{{ typeTag(card) }}</span>
          }
        </div>

        <tm-switch data-field="required" [checked]="card.parameter.required === true" (checkedChange)="set(card, { required: $event || undefined })">
          {{ text('parameters.required') }}
        </tm-switch>

        <!-- The label in each content slot, the key as the placeholder. -->
        @for (slot of state.slots(); track slot.slot) {
          <tm-form-field [label]="slot.symbol === '' ? text('item.label') : text('item.labelSlot', { language: slot.symbol })" size="sm">
            <input tmInput [dir]="slot.dir" [value]="labelOf(card.parameter, slot.slot)" [placeholder]="card.name" (valueChange)="setLabel(card, slot.slot, $event)" />
          </tm-form-field>
        }

        <!-- The default, an expression of constants. -->
        <tm-form-field [label]="text('item.default')" size="sm" data-field="default">
          <tm-expression-editor
            clause="constant"
            [root]="state.root()"
            [rows]="1"
            [readonly]="!state.editable()"
            [value]="card.parameter.default ?? ''"
            (valueChange)="setDefault(card, $event)"
          />
        </tm-form-field>

        <!-- The display and its format, by the type. -->
        @if (displaysOf(card); as displays) {
          @if (displays.length > 0) {
            <tm-form-field [label]="text('item.display')" size="sm" data-field="display">
              <tm-select size="sm" [value]="card.parameter.display ?? none" (valueChange)="setDisplay(card, $event)">
                <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
                @for (display of displays; track display) {
                  <tm-option [value]="display" [label]="text('display.' + display)">{{ text('display.' + display) }}</tm-option>
                }
              </tm-select>
            </tm-form-field>
          }
        }
        @if (card.parameter.display; as display) {
          @if (decimalDisplays.has(display)) {
            <tm-form-field [label]="text('item.decimals')" size="sm">
              <input tmNumber [value]="card.parameter.format?.decimals ?? null" (valueChange)="setFormat(card, { decimals: $event ?? undefined })" [min]="0" [max]="maxDecimals" />
            </tm-form-field>
          }
          @if (groupedDisplays.has(display)) {
            <tm-switch [checked]="card.parameter.format?.grouping !== false" (checkedChange)="setFormat(card, { grouping: $event ? undefined : false })">
              {{ text('item.grouping') }}
            </tm-switch>
          }
          @if (display === 'date') {
            <tm-form-field [label]="text('item.dateStyle')" size="sm">
              <tm-select size="sm" [value]="card.parameter.format?.dateStyle ?? none" (valueChange)="setFormat(card, { dateStyle: $event === none ? undefined : $event })">
                <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
                @for (style of dateStyles; track style) {
                  <tm-option [value]="style" [label]="text('item.dateStyleValue.' + style)">{{ text('item.dateStyleValue.' + style) }}</tm-option>
                }
              </tm-select>
            </tm-form-field>
          }
          @if (display === 'date' || calendarDisplays.has(display)) {
            <tm-form-field [label]="text('item.calendar')" size="sm">
              <tm-select size="sm" [value]="card.parameter.format?.calendar ?? none" (valueChange)="setFormat(card, { calendar: $event === none ? undefined : $event })">
                <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
                @for (calendar of calendars(); track calendar) {
                  <tm-option [value]="calendar" [label]="calendarName(calendar)">{{ calendarName(calendar) }}</tm-option>
                }
              </tm-select>
            </tm-form-field>
          }
          @if (display === 'enum') {
            <tm-form-field [label]="text('item.enumName')" size="sm">
              <input tmInput dir="ltr" [value]="card.parameter.format?.enum ?? ''" (valueChange)="setFormat(card, { enum: $event || undefined })" />
            </tm-form-field>
          }
        }

        <!-- The entity whose id the value holds: the compared one, else one to pick for a number. -->
        @if (card.inferred?.entity; as entity) {
          <p class="tm-studio-parameters__compared" data-field="entity">{{ text('parameters.compared', { entity: entityName(entity) }) }}</p>
        } @else if (typeOf(card) === 'Numeric') {
          <tm-form-field [label]="text('parameters.entity')" size="sm" data-field="entity">
            <tm-select size="sm" [value]="card.parameter.entity ?? none" (valueChange)="set(card, { entity: $event === none ? undefined : $event, display: undefined, format: undefined })">
              <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
              @for (root of state.roots(); track root.name) {
                <tm-option [value]="root.name" [label]="root.label">{{ root.label }}</tm-option>
              }
            </tm-select>
          </tm-form-field>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .tm-studio-parameters__card {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      padding: var(--space-2);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-md);
    }

    .tm-studio-parameters__head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-2);
    }

    .tm-studio-parameters__key {
      font-family: var(--font-mono);
      font-size: var(--text-sm);
      font-weight: 600;
    }

    .tm-studio-parameters__type {
      padding-inline: var(--space-1);
      border-radius: var(--radius-sm);
      background: var(--surface-sunken);
      color: var(--text-secondary);
      font-size: var(--text-xs);
    }

    /* The pick is warning-toned: the uses leave the type to the author. */
    .tm-studio-parameters__pick {
      border-radius: var(--field-radius);
      box-shadow: 0 0 0 var(--border-width) var(--warning-border);
    }

    .tm-studio-parameters__compared {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-xs);
    }
  `,
})
export class TmStudioParameters {
  /** The studio's state. */
  protected readonly state = inject(ɵTmStudioState);

  readonly #entities = inject(TmEntities);
  readonly #l10n = inject(TmLocalization);

  /** A select's "Default" choice. */
  protected readonly none = '';

  /** The types a parameter may take. */
  protected readonly types = TYPES;

  /** The date styles. */
  protected readonly dateStyles = ['numeric', 'medium', 'long'] as const;

  /** The displays that take decimals. */
  protected readonly decimalDisplays = ɵTM_REPORT_DECIMAL_DISPLAYS;

  /** The displays that take digit grouping. */
  protected readonly groupedDisplays = ɵTM_REPORT_GROUPED_DISPLAYS;

  /** The most decimals a format takes. */
  protected readonly maxDecimals = ɵTM_REPORT_MAX_DECIMALS;

  /** The displays that take a calendar. */
  protected readonly calendarDisplays = ɵTM_STUDIO_CALENDAR_DISPLAYS;

  /** The tenant's calendars. */
  protected readonly calendars = this.#l10n.calendars;

  /** The cards, once the checks run. */
  protected readonly cards = computed(() => this.state.checks()?.cards() ?? []);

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
   * A Queryex type's name.
   *
   * @param type - The type.
   * @returns Its name.
   */
  protected typeName(type: string): string {
    return this.#l10n.ɵtext(`tm.queryex.type.${type}`, undefined, type)();
  }

  /**
   * A card's type tag: the check's type, else the stored one, else why there is none.
   *
   * @param card - The card.
   * @returns The tag's text.
   */
  protected typeTag(card: ɵTmStudioCard): string {
    const type = card.inferred?.type ?? card.parameter.type;
    if (type !== null && type !== undefined) {
      return this.typeName(type);
    }
    return this.#l10n.ɵtext(card.inferred?.conflicting === true ? 'tm.queryex.conflicting' : 'tm.queryex.untyped')();
  }

  /**
   * A card's type in effect: the picked or stored one, else the check's.
   *
   * @param card - The card.
   * @returns The type, or `null` while unknown.
   */
  protected typeOf(card: ɵTmStudioCard): string | null {
    return card.parameter.type ?? card.inferred?.type ?? null;
  }

  /**
   * The displays a card's type takes; none for a number that holds an entity's id.
   *
   * @param card - The card.
   * @returns The displays.
   */
  protected displaysOf(card: ɵTmStudioCard): readonly TmReportDisplay[] {
    if ((card.inferred?.entity ?? card.parameter.entity) !== undefined) {
      return [];
    }
    return DISPLAYS[this.typeOf(card) ?? ''] ?? [];
  }

  /**
   * An entity's name.
   *
   * @param entity - The entity.
   * @returns Its singular label.
   */
  protected entityName(entity: string): string {
    return this.#entities.label(entity)();
  }

  /**
   * A calendar's name.
   *
   * @param code - The calendar's code.
   * @returns Its name.
   */
  protected calendarName(code: string): string {
    return this.#l10n.ɵtext(`Calendar_${code}`, undefined, code)();
  }

  /**
   * A parameter's label in a content slot.
   *
   * @param parameter - The parameter.
   * @param slot - The slot.
   * @returns The label, or `''`.
   */
  protected labelOf(parameter: TmReportParameter, slot: 1 | 2 | 3): string {
    return parameter[ɵtmSlotName('label', slot)] ?? '';
  }

  /**
   * Changes a card's settings.
   *
   * @param card - The card.
   * @param patch - The members; an `undefined` one is removed.
   */
  protected set(card: ɵTmStudioCard, patch: Readonly<Partial<Record<keyof TmReportParameter, unknown>>>): void {
    this.state.checks()?.setParameter(card.name, patch);
  }

  /**
   * Changes a card's label in a content slot.
   *
   * @param card - The card.
   * @param slot - The slot.
   * @param label - The label; empty removes it.
   */
  protected setLabel(card: ɵTmStudioCard, slot: 1 | 2 | 3, label: string): void {
    this.set(card, { [ɵtmSlotName('label', slot)]: label === '' ? undefined : label });
  }

  // Spec 0034 §12.4: a default of a whole year, quarter, day or week proposes an integer without grouping.
  /**
   * Changes a card's default, proposing the integer display a date part's default reads best in.
   *
   * @param card - The card.
   * @param value - The expression; empty removes it.
   */
  protected setDefault(card: ɵTmStudioCard, value: string): void {
    if (value === (card.parameter.default ?? '')) {
      return;
    }
    const integer = card.parameter.display === undefined && ɵtmStudioDefaultDisplay({ expr: value }, null, false) === 'integer';
    this.set(card, { default: value === '' ? undefined : value, ...(integer && { display: 'integer', format: { ...card.parameter.format, grouping: false } }) });
  }

  /**
   * Changes a card's display, dropping the format members it does not take.
   *
   * @param card - The card.
   * @param value - The display, or the default choice.
   */
  protected setDisplay(card: ɵTmStudioCard, value: string | undefined): void {
    this.set(card, { display: value === this.none ? undefined : value, format: undefined });
  }

  /**
   * Changes members of a card's format; empty format goes.
   *
   * @param card - The card.
   * @param patch - The members; an `undefined` one is removed.
   */
  protected setFormat(card: ɵTmStudioCard, patch: Readonly<Partial<Record<keyof TmReportFormat, unknown>>>): void {
    const next = { ...card.parameter.format, ...patch } as Record<string, unknown>;
    for (const member of Object.keys(patch)) {
      if (next[member] === undefined) {
        delete next[member];
      }
    }
    this.set(card, { format: Object.keys(next).length === 0 ? undefined : next });
  }
}
