// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal, linkedSignal, type Signal, signal } from '@angular/core';
import {
  TmEntities,
  TmLocalization,
  type TmPathResolution,
  type TmReportChoice,
  type TmReportColumn,
  type TmReportDimension,
  type TmReportDisplay,
  type TmReportFormat,
  type TmReportValueType,
} from '@tellma/core';
import { injectTmQueryexDraft, TmExpressionEditor } from '@tellma/core/expression-editor';
import { ɵTM_REPORT_DECIMAL_DISPLAYS, ɵTM_REPORT_GROUPED_DISPLAYS, ɵTM_REPORT_MAX_DECIMALS } from '@tellma/core/reports';
import { TmButton } from '@tellma/core-ui/button';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmInput } from '@tellma/core-ui/input';
import { TmNumber } from '@tellma/core-ui/number';
import { TmOption, TmSelect } from '@tellma/core-ui/select';
import { TmSwitch } from '@tellma/core-ui/switch';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import {
  ɵtmStudioDefaultDisplay,
  ɵtmStudioDisplays,
  ɵtmStudioExprType,
  ɵtmStudioFill,
  ɵtmStudioFit,
  ɵtmStudioText,
  ɵtmStudioValues,
  ɵtmStudioValueType,
  ɵtmStudioWithout,
  ɵtmStudioWithText,
  ɵTM_STUDIO_CALENDAR_DISPLAYS,
  ɵTM_STUDIO_DATED_DISPLAYS,
  type ɵTmStudioList,
} from './tm-studio-model';
import { ɵTmStudioState } from './tm-studio-state';

// The open item's editor (spec 0034 §12.3): its expression, its label in
// each content slot, its display and format with the preview's resolved
// ones as placeholders, a Labels table with "Fill from preview", and a
// dimension's order, auto-expand and tree. An unset control shows the
// default; choosing a value stores it, and "Default" removes it again. A
// change of the display or the expression drops the format members the
// editor stops showing, so the save never refuses a member out of sight.

/** The lists whose terms are dimensions, with an order and a tree. */
const DIMENSION_LISTS: ReadonlySet<ɵTmStudioList> = new Set(['rows', 'pivotColumns', 'dimensions']);

/** A select's "Default" choice, which removes the stored value. */
const DEFAULT = '';

/** The next id suffix of a tree hint. */
let nextId = 0;

/**
 * A format without the members set to `undefined`.
 *
 * @param format - The format.
 * @returns The format, or `undefined` when nothing is left.
 */
function pruned(format: TmReportFormat): TmReportFormat | undefined {
  const kept = Object.fromEntries(Object.entries(format).filter(([, value]) => value !== undefined));
  return Object.keys(kept).length === 0 ? undefined : (kept as TmReportFormat);
}

/**
 * The open item's editor. Internal.
 */
@Component({
  selector: 'tm-studio-item-editor',
  imports: [TmButton, TmExpressionEditor, TmFormField, TmIcon, TmInput, TmNumber, TmOption, TmSelect, TmSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-studio-item-editor' },
  template: `
    <!-- The expression, checked on the editor's own draft. -->
    <tm-form-field [label]="text('item.expression')" size="sm" data-field="expression">
      <tm-expression-editor clause="select" [draft]="draft" [rows]="2" [value]="expression()" (valueChange)="setText($event)" />
    </tm-form-field>

    <!-- The label in each content slot; empty shows the field's own. -->
    @for (slot of state.slots(); track slot.slot) {
      <tm-form-field [label]="slot.symbol === '' ? text('item.label') : text('item.labelSlot', { language: slot.symbol })" size="sm">
        <input tmInput [dir]="slot.dir" [value]="labelIn(slot.suffix)" [placeholder]="placeholderIn(slot.slot)" (valueChange)="setLabel(slot.suffix, $event)" />
      </tm-form-field>
    }

    <!-- The display, with the preview's resolved one as the placeholder. -->
    @if (displays().length > 0) {
      <tm-form-field [label]="text('item.display')" size="sm" data-field="display">
        <tm-select size="sm" [value]="term().display ?? undefined" (valueChange)="setDisplay($event)" [placeholder]="defaultLabel(fallbackDisplay())">
          <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
          @for (display of displays(); track display) {
            <tm-option [value]="display" [label]="text('display.' + display)">{{ text('display.' + display) }}</tm-option>
          }
        </tm-select>
      </tm-form-field>
    }

    <!-- The format, by the display in effect. -->
    @if (decimals()) {
      <tm-form-field [label]="text('item.decimals')" size="sm" data-field="decimals">
        <input
          tmNumber
          [value]="term().format?.decimals ?? null"
          (valueChange)="setFormat({ decimals: $event ?? undefined })"
          [min]="0"
          [max]="maxDecimals"
          [placeholder]="placeholderDecimals()"
        />
      </tm-form-field>
    }
    @if (grouped()) {
      <tm-form-field [label]="text('item.grouping')" size="sm" data-field="grouping">
        <tm-select size="sm" [value]="flag(term().format?.grouping)" (valueChange)="setFormat({ grouping: unflag($event) })" [placeholder]="defaultFlag(column()?.format?.grouping)">
          <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
          <tm-option value="yes" [label]="text('item.yes')">{{ text('item.yes') }}</tm-option>
          <tm-option value="no" [label]="text('item.no')">{{ text('item.no') }}</tm-option>
        </tm-select>
      </tm-form-field>
    }
    @if (dated()) {
      <tm-form-field [label]="text('item.dateStyle')" size="sm" data-field="dateStyle">
        <tm-select
          size="sm"
          [value]="term().format?.dateStyle ?? undefined"
          (valueChange)="setFormat({ dateStyle: unset($event) })"
          [placeholder]="defaultText('item.dateStyleValue.' + (column()?.format?.dateStyle ?? 'medium'))"
        >
          <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
          @for (style of dateStyles; track style) {
            <tm-option [value]="style" [label]="text('item.dateStyleValue.' + style)">{{ text('item.dateStyleValue.' + style) }}</tm-option>
          }
        </tm-select>
      </tm-form-field>
    }
    @if (calendared()) {
      <tm-form-field [label]="text('item.calendar')" size="sm" data-field="calendar">
        <tm-select
          size="sm"
          [value]="term().format?.calendar ?? undefined"
          (valueChange)="setFormat({ calendar: unset($event) })"
          [placeholder]="calendarDefault()"
        >
          <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
          @for (calendar of calendars(); track calendar) {
            <tm-option [value]="calendar" [label]="calendarName(calendar)">{{ calendarName(calendar) }}</tm-option>
          }
        </tm-select>
      </tm-form-field>
    }

    <!-- Labels: a String term's named enum, or a table of labels the preview can fill. -->
    @if (effectiveDisplay() === 'enum') {
      @if (namedEnum(); as named) {
        <tm-form-field [label]="text('item.enumName')" size="sm" data-field="enumName">
          <tm-select size="sm" [value]="table() ? none : named" (valueChange)="setLabels($event, named)">
            <tm-option [value]="none" [label]="text('item.enumNone')">{{ text('item.enumNone') }}</tm-option>
            <tm-option [value]="named" [label]="named">{{ named }}</tm-option>
          </tm-select>
        </tm-form-field>
      }
      @if (table()) {
        <div class="tm-studio-item-editor__choices" role="group" [attr.aria-label]="text('choices.title')">
          <table class="tm-studio-item-editor__table">
            <thead>
              <tr>
                <th scope="col">{{ text('choices.value') }}</th>
                @for (slot of state.slots(); track slot.slot) {
                  <th scope="col">{{ slot.symbol === '' ? text('choices.label') : text('choices.labelSlot', { language: slot.symbol }) }}</th>
                }
                <th scope="col"><span class="tm-studio-item-editor__hidden">{{ text('item.remove', { label: '' }) }}</span></th>
              </tr>
            </thead>
            <tbody>
              @for (choice of choices(); track $index; let index = $index) {
                <tr>
                  <td>
                    <input tmInput size="sm" dir="ltr" [value]="valueText(choice.value)" [attr.aria-label]="text('choices.value')" (valueChange)="setChoice(index, { value: parsed($event) })" />
                  </td>
                  @for (slot of state.slots(); track slot.slot) {
                    <td>
                      <input
                        tmInput
                        size="sm"
                        [dir]="slot.dir"
                        [value]="choiceLabel(choice, slot.suffix)"
                        [attr.aria-label]="slot.symbol === '' ? text('choices.label') : text('choices.labelSlot', { language: slot.symbol })"
                        (valueChange)="setChoiceLabel(index, slot.suffix, $event)"
                      />
                    </td>
                  }
                  <td>
                    <button
                      type="button"
                      tmButton
                      variant="ghost"
                      size="sm"
                      [attr.aria-label]="text('choices.remove', { value: valueText(choice.value) })"
                      (click)="removeChoice(index)"
                    >
                      <tm-icon [svg]="removeGlyph" />
                    </button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <div class="tm-studio-item-editor__actions">
            <button type="button" tmButton size="sm" variant="ghost" [disabled]="choices().length >= max" (click)="addChoice()">
              <tm-icon [svg]="addGlyph" />
              {{ text('choices.add') }}
            </button>
            <button type="button" tmButton size="sm" (click)="fill()">{{ text('choices.fill') }}</button>
          </div>
          <p class="tm-studio-item-editor__status" role="status">{{ fillNotice() }}</p>
        </div>
      }
    }

    <!-- A dimension's order, auto-expand and tree. -->
    @if (dimension()) {
      <tm-form-field [label]="text('item.order')" size="sm" data-field="order">
        <tm-select size="sm" [value]="term().order ?? undefined" (valueChange)="setDimension({ order: unset($event) })" [placeholder]="text('item.default')">
          <tm-option [value]="none" [label]="text('item.default')">{{ text('item.default') }}</tm-option>
          <tm-option value="asc" [label]="text('item.orderValue.asc')">{{ text('item.orderValue.asc') }}</tm-option>
          <tm-option value="desc" [label]="text('item.orderValue.desc')">{{ text('item.orderValue.desc') }}</tm-option>
        </tm-select>
      </tm-form-field>
      <!-- Both default to on: turning one off stores false, and turning it on again removes the member. -->
      @if (list() !== 'dimensions') {
        <tm-switch data-field="expand" [checked]="term().expand ?? true" (checkedChange)="setDimension({ expand: $event ? undefined : false })">{{ text('item.expand') }}</tm-switch>
      }
      @if (treeable()) {
        <tm-switch data-field="tree" [checked]="term().tree ?? true" (checkedChange)="setDimension({ tree: $event ? undefined : false })" [aria-describedby]="treeHintId">{{ text('item.tree') }}</tm-switch>
        <p class="tm-studio-item-editor__hint" [id]="treeHintId">{{ text('item.treeHint') }}</p>
      }
    }

    <button type="button" tmButton size="sm" class="tm-studio-item-editor__done" (click)="state.open.set(null)">{{ text('item.close') }}</button>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .tm-studio-item-editor__table {
      inline-size: 100%;
      border-collapse: collapse;
      font-size: var(--text-sm);
    }

    .tm-studio-item-editor__table th {
      color: var(--text-secondary);
      font-weight: 600;
      text-align: start;
    }

    .tm-studio-item-editor__table td {
      padding-block: var(--space-1);
      padding-inline-end: var(--space-1);
    }

    .tm-studio-item-editor__actions {
      display: flex;
      gap: var(--space-2);
    }

    .tm-studio-item-editor__status,
    .tm-studio-item-editor__hint {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-xs);
    }

    .tm-studio-item-editor__status:empty {
      display: none;
    }

    .tm-studio-item-editor__hidden {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    .tm-studio-item-editor__done {
      align-self: flex-end;
    }
  `,
})
export class TmStudioItemEditor {
  /** The term's list. */
  readonly list: InputSignal<ɵTmStudioList> = input.required<ɵTmStudioList>();

  /** The term. */
  readonly term: InputSignal<TmReportDimension> = input.required<TmReportDimension>();

  /** The term's position in its list. */
  readonly index: InputSignal<number> = input.required<number>();

  /** The studio's state. */
  protected readonly state = inject(ɵTmStudioState);

  readonly #entities = inject(TmEntities);
  readonly #l10n = inject(TmLocalization);

  // Spec 0034 §12.7 step 2: the open item checks on its own draft, with the parameter types the author picked.
  /** The editor's own draft: the root's, aggregating for every type but a list, with the picked parameter types. */
  protected readonly draft = injectTmQueryexDraft({
    root: this.state.root,
    aggregate: computed(() => this.state.kind() !== 'List'),
    parameters: computed(() => this.state.checks()?.confirmed() ?? []),
  });

  /** A select's "Default" choice. */
  protected readonly none = DEFAULT;

  /** The most labels a table holds. */
  protected readonly max = 100;

  /** The date styles. */
  protected readonly dateStyles = ['numeric', 'medium', 'long'] as const;

  /** The glyph on the Labels table's Add button. */
  protected readonly addGlyph = Plus;

  /** The glyph on a label row's remove button. */
  protected readonly removeGlyph = X;

  /** The tree hint's id. */
  protected readonly treeHintId = `tm-studio-tree-hint-${nextId++}`;

  /** The last fill's notice, or `''`. */
  protected readonly fillNotice = signal('');

  /** The term's text. */
  protected readonly expression = computed(() => ɵtmStudioText(this.term()));

  /** The preview's column of the term. */
  protected readonly column: Signal<TmReportColumn | undefined> = computed(() => this.state.column(this.list(), this.index()));

  /** The term's path, resolved on the root. */
  readonly #resolution = computed(() => this.#resolve(this.term()));

  /**
   * Whether the author picked "A table of labels" over the property's named
   * enum for this item, before its first label: until then the term stores
   * neither, and the report shows the named enum.
   */
  readonly #tableChosen = linkedSignal({ source: () => `${this.list()}/${this.index()}`, computation: () => false });

  /** The term's Queryex type: the preview's, else its property's, else its expression's call's; `null` for one that takes no display. */
  readonly #type: Signal<TmReportValueType | null> = computed(() => this.#typeOf(this.term(), this.#resolution()));

  /** The enum a path's property names, when it ends in one. */
  protected readonly namedEnum = computed(() => this.#namedOf(this.#resolution()));

  /** The displays the term takes. */
  protected readonly displays = computed(() => ɵtmStudioDisplays(this.#type()));

  /** The display the term shows with none set: the preview's resolved one, else the default by its type. */
  protected readonly fallbackDisplay = computed(() => this.#fallbackOf(this.term(), this.#type(), this.namedEnum()));

  /** The display in effect. */
  protected readonly effectiveDisplay = computed(() => this.term().display ?? this.fallbackDisplay());

  /** The most decimals a format takes. */
  protected readonly maxDecimals = ɵTM_REPORT_MAX_DECIMALS;

  /** Whether the format takes decimals. */
  protected readonly decimals = computed(() => ɵTM_REPORT_DECIMAL_DISPLAYS.has(this.effectiveDisplay() as TmReportDisplay));

  /** Whether the format takes digit grouping. */
  protected readonly grouped = computed(() => ɵTM_REPORT_GROUPED_DISPLAYS.has(this.effectiveDisplay() as TmReportDisplay));

  /** Whether the format takes a date style. */
  protected readonly dated = computed(() => ɵTM_STUDIO_DATED_DISPLAYS.has(this.effectiveDisplay() as TmReportDisplay));

  /** Whether the format takes a calendar. */
  protected readonly calendared = computed(() => ɵTM_STUDIO_CALENDAR_DISPLAYS.has(this.effectiveDisplay() as TmReportDisplay));

  /** The tenant's calendars. */
  protected readonly calendars = this.#l10n.calendars;

  /** The decimals' placeholder: the preview's format, else the column's scale. */
  protected readonly placeholderDecimals = computed(() => {
    const column = this.column();
    const decimals = column?.format?.decimals ?? column?.scale;
    return decimals === undefined ? '' : this.defaultLabelText(String(decimals));
  });

  /** The calendar's placeholder: the preview's, else the tenant's first. */
  protected readonly calendarDefault = computed(() => this.defaultLabelText(this.calendarName(this.column()?.format?.calendar ?? this.calendars()[0] ?? 'gc')));

  /** The labels table's rows. */
  protected readonly choices = computed(() => this.term().format?.choices ?? []);

  // Spec 0033 §3.2: a path to an enum property shows that enum by default, so
  // the table shows only for a term with no named enum, or once the author
  // picks it or the term holds labels of its own.
  /** Whether the Labels table shows in place of the named enum. */
  protected readonly table = computed(() => {
    const format = this.term().format;
    if (format?.enum !== undefined) {
      return false;
    }
    return this.namedEnum() === null || format?.choices !== undefined || this.#tableChosen();
  });

  /** Whether the term is a dimension, with an order, auto-expand and a tree. */
  protected readonly dimension = computed(() => DIMENSION_LISTS.has(this.list()));

  /** Whether the term is a navigation to a tree entity. */
  protected readonly treeable = computed(() => {
    const end = this.#resolution()?.end;
    return end?.kind === 'navigation' && this.#entities.get(end.navigation.target).capabilities.has('tree');
  });

  /**
   * A term's path, resolved on the root.
   *
   * @param term - The term.
   * @returns The resolution, or `null` for an expression or before a root is chosen.
   */
  #resolve(term: TmReportDimension): TmPathResolution | null {
    const path = term.path;
    return path === undefined || this.state.root() === '' ? null : this.#entities.resolve(this.state.root(), path);
  }

  /**
   * A term's Queryex type: the preview's, else its property's, else its expression's call's.
   *
   * @param term - The term.
   * @param resolution - Its path's resolution.
   * @returns The type, or `null` for one that takes no display.
   */
  #typeOf(term: TmReportDimension, resolution: TmPathResolution | null): TmReportValueType | null {
    // Spec 0033 §3.2: a navigation or a text group takes no display.
    if (resolution !== null && resolution.end.kind !== 'value') {
      return null;
    }
    const column = this.state.column(this.list(), this.index(), term);
    if (column !== undefined) {
      return column.type;
    }
    if (resolution !== null && resolution.end.kind === 'value') {
      return ɵtmStudioValueType(resolution.end.property.type);
    }
    return term.expr === undefined ? null : ɵtmStudioExprType(term.expr);
  }

  /**
   * The enum a path's property names.
   *
   * @param resolution - The path's resolution.
   * @returns The enum's name, or `null` when the path ends in no enum property.
   */
  #namedOf(resolution: TmPathResolution | null): string | null {
    return resolution?.end.kind === 'value' ? (resolution.end.property.enum ?? null) : null;
  }

  /**
   * The display a term shows with none set: the preview's resolved one, else the default by its type.
   *
   * @param term - The term.
   * @param type - Its Queryex type.
   * @param named - The enum its property names.
   * @returns The display, or `null` for none.
   */
  #fallbackOf(term: TmReportDimension, type: TmReportValueType | null, named: string | null): TmReportDisplay | null {
    return this.state.column(this.list(), this.index(), term)?.display ?? ɵtmStudioDefaultDisplay(term, type, named !== null);
  }

  /**
   * A changed term without the members its editor no longer shows for it.
   *
   * @param term - The changed term.
   * @returns The term to store.
   */
  #fitted(term: TmReportDimension): TmReportDimension {
    const resolution = this.#resolve(term);
    const type = this.#typeOf(term, resolution);
    const named = this.#namedOf(resolution);
    return ɵtmStudioFit(term, ɵtmStudioDisplays(type), this.#fallbackOf(term, type, named), named);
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
   * A placeholder naming a default.
   *
   * @param value - The default's text.
   * @returns "Number (default)".
   */
  protected defaultLabelText(value: string): string {
    return this.text('item.defaultValue', { value });
  }

  /**
   * A display's placeholder as the default.
   *
   * @param display - The display, or `null`.
   * @returns The placeholder.
   */
  protected defaultLabel(display: TmReportDisplay | null): string {
    return display === null ? this.text('item.default') : this.defaultLabelText(this.text(`display.${display}`));
  }

  /**
   * A string's placeholder as the default.
   *
   * @param key - The string's key.
   * @returns The placeholder.
   */
  protected defaultText(key: string): string {
    return this.defaultLabelText(this.text(key));
  }

  /**
   * A yes-or-no default's placeholder.
   *
   * @param value - The default, or `undefined` when unknown.
   * @returns The placeholder.
   */
  protected defaultFlag(value: boolean | undefined): string {
    return value === undefined ? this.text('item.default') : this.defaultText(value ? 'item.yes' : 'item.no');
  }

  /**
   * A calendar's name.
   *
   * @param code - The calendar, such as `uq`.
   * @returns Its name.
   */
  protected calendarName(code: string): string {
    return this.#l10n.ɵtext(`Calendar_${code}`, undefined, code)();
  }

  /**
   * A label slot's value.
   *
   * @param suffix - The slot's suffix.
   * @returns The label, or `''`.
   */
  protected labelIn(suffix: '' | '2' | '3'): string {
    return this.term()[`label${suffix}`] ?? '';
  }

  /**
   * A label slot's placeholder: slot 1's label in another slot, else the preview's or the field's label.
   *
   * @param slot - The slot.
   * @returns The placeholder.
   */
  protected placeholderIn(slot: 1 | 2 | 3): string {
    const term = this.term();
    if (slot !== 1 && term.label !== undefined) {
      return term.label;
    }
    return this.state.labelOf({ ...term, label: undefined, label2: undefined, label3: undefined });
  }

  /**
   * A choice's label in a slot.
   *
   * @param choice - The choice.
   * @param suffix - The slot's suffix.
   * @returns The label, or `''`.
   */
  protected choiceLabel(choice: TmReportChoice, suffix: '' | '2' | '3'): string {
    return choice[`label${suffix}`] ?? '';
  }

  /**
   * A choice's value as its input shows it.
   *
   * @param value - The value.
   * @returns The text.
   */
  protected valueText(value: string | number | boolean): string {
    return String(value);
  }

  /**
   * A typed value from its input's text, by the term's type.
   *
   * @param text - The text.
   * @returns The value.
   */
  protected parsed(text: string): string | number | boolean {
    const type = this.#type();
    if (type === 'Numeric' && text.trim() !== '' && Number.isFinite(Number(text))) {
      return Number(text);
    }
    if (type === 'Bool' && (text === 'true' || text === 'false')) {
      return text === 'true';
    }
    return text;
  }

  /**
   * A stored flag as a select's value.
   *
   * @param value - The flag.
   * @returns `yes`, `no` or `undefined`.
   */
  protected flag(value: boolean | undefined): string | undefined {
    return value === undefined ? undefined : value ? 'yes' : 'no';
  }

  /**
   * A select's value as a stored flag.
   *
   * @param value - The value.
   * @returns The flag, or `undefined` for the default.
   */
  protected unflag(value: string | undefined): boolean | undefined {
    return value === 'yes' ? true : value === 'no' ? false : undefined;
  }

  /**
   * A select's choice with its Default option, whose value is empty, as unset.
   *
   * @param value - The choice.
   * @returns The choice, or `undefined` for Default.
   */
  protected unset<T extends string>(value: T | undefined): T | undefined {
    return (value as string | undefined) === DEFAULT ? undefined : value;
  }

  /**
   * Writes a label row's label in one content slot; empty removes it.
   *
   * @param index - The row.
   * @param suffix - The slot's member suffix: `''`, `'2'` or `'3'`.
   * @param label - The label.
   */
  protected setChoiceLabel(index: number, suffix: string, label: string): void {
    this.setChoice(index, { [`label${suffix}`]: label === '' ? undefined : label });
  }

  /**
   * Writes the term's text: a bare path as a path, anything else as an
   * expression, without the display and format members the new text no
   * longer takes.
   *
   * @param text - The text.
   */
  protected setText(text: string): void {
    if (text !== this.expression()) {
      this.#replace(this.#fitted(ɵtmStudioWithText(this.term(), text)));
    }
  }

  /**
   * Writes a label slot.
   *
   * @param suffix - The slot's suffix.
   * @param value - The label; empty removes it.
   */
  protected setLabel(suffix: '' | '2' | '3', value: string): void {
    const rest = ɵtmStudioWithout(this.term(), `label${suffix}` as 'label');
    this.#replace(value === '' ? rest : { ...rest, [`label${suffix}`]: value });
  }

  /**
   * Writes the display, without the format members the new one does not
   * take; "Default" removes it.
   *
   * @param display - The display, or the default.
   */
  protected setDisplay(display: TmReportDisplay | typeof DEFAULT | undefined): void {
    const rest = ɵtmStudioWithout(this.term(), 'display');
    this.#replace(this.#fitted(display === undefined || display === DEFAULT ? rest : { ...rest, display }));
  }

  /**
   * Writes members of the format; an `undefined` member is removed.
   *
   * @param patch - The members.
   */
  protected setFormat(patch: Partial<Record<keyof TmReportFormat, unknown>>): void {
    const rest = ɵtmStudioWithout(this.term(), 'format');
    const format = pruned({ ...this.term().format, ...patch } as TmReportFormat);
    this.#replace(format === undefined ? rest : { ...rest, format });
  }

  /**
   * Picks the term's labels: the property's named enum, which the term then
   * names, or a table of its own, which shows empty until a label is added.
   *
   * @param choice - The select's value: the enum's name, or the table's.
   * @param named - The property's named enum.
   */
  protected setLabels(choice: string | undefined, named: string): void {
    const table = choice === this.none;
    this.#tableChosen.set(table);
    this.setFormat({ enum: table ? undefined : named });
  }

  /**
   * Writes members of a dimension; an `undefined` member is removed.
   *
   * @param patch - The members.
   */
  protected setDimension(patch: Partial<Pick<TmReportDimension, 'order' | 'expand' | 'tree'>> | Record<string, unknown>): void {
    const next = { ...this.term(), ...patch } as Record<string, unknown>;
    for (const name of Object.keys(patch)) {
      if (next[name] === undefined) {
        delete next[name];
      }
    }
    this.#replace(next as TmReportDimension);
  }

  /**
   * Changes one label row.
   *
   * @param index - The row.
   * @param patch - Its members; an `undefined` member is removed.
   */
  protected setChoice(index: number, patch: Record<string, unknown>): void {
    const choices = this.choices().map((choice, at) => {
      if (at !== index) {
        return choice;
      }
      const next = { ...choice, ...patch } as Record<string, unknown>;
      for (const name of Object.keys(patch)) {
        if (next[name] === undefined) {
          delete next[name];
        }
      }
      return next as unknown as TmReportChoice;
    });
    this.setFormat({ choices });
  }

  /** Adds an empty label row. */
  protected addChoice(): void {
    if (this.choices().length < this.max) {
      this.setFormat({ choices: [...this.choices(), { value: '' }] });
    }
  }

  /**
   * Removes a label row.
   *
   * @param index - The row.
   */
  protected removeChoice(index: number): void {
    const choices = this.choices().filter((_, at) => at !== index);
    // The table stays when its last label goes, rather than giving way to the named enum.
    this.#tableChosen.set(true);
    this.setFormat({ choices: choices.length === 0 ? undefined : choices });
  }

  /** Adds a row for each distinct value of the preview's page that has none, up to the 100 a report keeps. */
  protected fill(): void {
    const column = this.column();
    if (column === undefined) {
      this.fillNotice.set(this.text('choices.noPreview'));
      return;
    }
    const { choices, capped, added } = ɵtmStudioFill(this.choices(), ɵtmStudioValues(this.state.result(), column));
    if (added > 0) {
      this.setFormat({ choices });
    }
    const counted = this.text('choices.filled', { n: added });
    this.fillNotice.set(capped ? `${counted} ${this.text('choices.capped')}` : counted);
  }

  /**
   * Replaces the term, keeping its editor open.
   *
   * @param next - The new term.
   */
  #replace(next: TmReportDimension): void {
    this.state.replaceTerm(this.list(), this.term(), next);
  }
}
