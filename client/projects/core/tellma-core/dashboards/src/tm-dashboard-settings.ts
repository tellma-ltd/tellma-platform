// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgTemplateOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  untracked,
  ViewEncapsulation,
  type Signal,
} from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import {
  TmEntities,
  TmLaunchCache,
  TmLocalization,
  TmPermissions,
  ɵTmClientMetadataStore,
  type TmDashboardParameter,
  type TmJson,
  type TmJsonObject,
  type TmReportChoice,
  type TmReportDisplay,
  type TmReportFormat,
  type TmReportParameterType,
} from '@tellma/core';
import type { TmDetailsContext } from '@tellma/core/details';
import { ɵTM_REPORT_DECIMAL_DISPLAYS, ɵTM_REPORT_GROUPED_DISPLAYS, ɵTM_REPORT_MAX_DECIMALS } from '@tellma/core/reports';
import { TmButton } from '@tellma/core-ui/button';
import { TmCheckbox } from '@tellma/core-ui/checkbox';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { TM_MODAL_DATA, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TmNumber } from '@tellma/core-ui/number';
import { TmReorderEmpty, TmReorderItem, TmReorderList } from '@tellma/core-ui/reorder-list';
import { TmOption, TmSelect } from '@tellma/core-ui/select';

import { ɵtmDashboardEditorStrings } from './tm-dashboard-editor-strings';

// The dashboard's settings dialog (spec 0035 §13.5), a chunk of its own the
// editor opens in a modal. It edits the working copy as the user types: the
// title per content slot, whose placeholder is the default title; the code;
// the refresh interval, empty for never; and the parameters, in a reorder
// list, each with its key, label per slot, type, entity (a searchable list,
// for a number only), required flag, and display with the format fields its
// type and display take (spec 0033 §4.6): decimals for a number or a percent,
// grouping for those and an integer, both within the server's bounds. A
// Save's error on one parameter shows on that parameter, by the index it
// names; one that names none shows above the list. A new parameter takes its type,
// entity, display and format from the first report parameter its key comes
// to feed (spec 0035 §10.1). Removing a parameter that widgets bind names
// those tiles first, and drops the bindings that name it; one whose removal
// would leave a required report parameter without a source the Save takes
// is refused, naming those tiles. A new key carries the parameter's
// bindings with it, as each keystroke lands; a key that is empty or another
// parameter's leaves them where they were, naming the tiles (D-513: spec
// 0035 §13.5 covers removal only).

/** What the editor gives the settings dialog. */
export interface TmDashboardSettingsData {
  /** The record's context, whose working copy the dialog edits. */
  readonly details: TmDetailsContext<TmJsonObject>;
  /** The member whose control takes focus as the dialog opens, such as `code`. */
  readonly focus?: string;
  /** The tiles a parameter feeds, by its key. */
  readonly feeds: (parameter: string) => TmParameterFeeds;
  /** The working copy with the bindings that name a parameter moved to its new key, or dropped for none. */
  readonly rebind: (from: string, to: string | null, model: TmJsonObject) => TmJsonObject;
  /** The members a new parameter of a key takes from the first report parameter it would feed; `null` when it would feed none. */
  readonly prefill: (parameter: string) => Partial<TmDashboardParameter> | null;
}

/** The tiles a dashboard parameter feeds, as its removal sees them. */
export interface TmParameterFeeds {
  /** The titles of the tiles it feeds, by the same key or by name. */
  readonly tiles: readonly string[];
  /** The titles of those its removal would leave with a required report parameter that a Save refuses. */
  readonly needing: readonly string[];
}

/** A parameter in the list, with an identity its key edits never change. */
interface TmParameterItem {
  /** The item's identity. */
  readonly id: string;
  /** The parameter. */
  readonly parameter: TmDashboardParameter;
}

/** The parameter types, in the type select's order. */
const TYPES: readonly TmReportParameterType[] = ['Numeric', 'String', 'Bool', 'Date', 'DateTime', 'DateTimeOffset', 'Guid'];

// spec 0033 §4.6
/** The displays each type takes, its default first. */
const DISPLAYS: Readonly<Partial<Record<TmReportParameterType, readonly TmReportDisplay[]>>> = {
  Numeric: ['number', 'integer', 'percent', 'monthName', 'weekdayName', 'enum'],
  String: ['text', 'enum'],
  Bool: ['bool', 'enum'],
  Date: ['date'],
};

/** The calendars a date or a month name may show in. */
const CALENDARS: readonly NonNullable<TmReportFormat['calendar']>[] = ['gc', 'uq', 'et'];

/** The date styles. */
const DATE_STYLES: readonly NonNullable<TmReportFormat['dateStyle']>[] = ['numeric', 'medium', 'long'];

/** The items created so far, which number their identities. */
let items = 0;

/**
 * A parameter's choice value as its type reads it: a number, a yes or no, or text.
 *
 * @param text - The value as typed.
 * @param type - The parameter's type.
 * @returns The value.
 */
function choiceValue(text: string, type: TmReportParameterType | undefined): string | number | boolean {
  if (type === 'Numeric' && text.trim() !== '' && Number.isFinite(Number(text))) {
    return Number(text);
  }
  return type === 'Bool' ? text.trim().toLowerCase() === 'true' : text;
}

/**
 * The dashboard's settings dialog. Internal: the dashboard editor opens it
 * in a modal.
 */
@Component({
  selector: 'tm-dashboard-settings',
  imports: [FormField, NgTemplateOutlet, TmButton, TmCheckbox, TmFormField, TmInput, TmModalFooter, TmNumber, TmOption, TmReorderEmpty, TmReorderItem, TmReorderList, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-dashboard-settings' },
  template: `
    <!-- The title per content slot, the code and the refresh interval -->
    @for (field of fields(); track field.json) {
      <tm-form-field [label]="field.label()" [attr.data-field]="field.json">
        @if (field.json === 'refreshMinutes') {
          <input tmNumber [formField]="numberNode(field.json)" [maxDecimals]="0" />
        } @else {
          <input tmInput [formField]="node(field.json)" [placeholder]="field.placeholder" [attr.maxlength]="field.maxLength" />
        }
      </tm-form-field>
    }

    <!-- The parameters, in the bar's order -->
    <section class="tm-dashboard-settings__parameters" [attr.data-field]="'parametersJson'" aria-labelledby="tm-dashboard-settings-parameters">
      <h3 id="tm-dashboard-settings-parameters" class="tm-dashboard-settings__heading">{{ text('parameters.list') }}</h3>
      <!-- A Save's errors on the parameters that name no parameter in the list -->
      @for (error of parametersErrors(); track $index) {
        <p class="tm-dashboard-settings__error" role="alert">{{ error }}</p>
      }
      <tm-reorder-list [items]="items()" (itemsChange)="reorder($event)" [itemKey]="itemKey" [itemLabel]="itemLabel" [ariaLabel]="text('parameters.list')">
        <ng-template tmReorderItem let-item [tmReorderItemOf]="items()">
          <div class="tm-dashboard-settings__item" [attr.data-parameter]="item.parameter.key" [attr.data-index]="positions().get(item.id)">
            <!-- A Save's errors on this parameter, by the index they name -->
            @for (error of errorsOf(item); track $index) {
              <p class="tm-dashboard-settings__error" role="alert">{{ error }}</p>
            }
            <!-- Key, label per slot, type and required -->
            <div class="tm-dashboard-settings__row">
              <tm-form-field [label]="text('parameters.key')">
                <input tmInput class="tm-dashboard-settings__key" [value]="item.parameter.key" (valueChange)="rekey(item, $event)" maxlength="64" />
              </tm-form-field>
              <!-- What a new key does to the tiles the parameter feeds, or comes to feed -->
              @if (notice()?.id === item.id) {
                <p class="tm-dashboard-settings__notice" role="status">{{ notice()!.text }}</p>
              }
              @for (slot of slots(); track slot.member) {
                <tm-form-field [label]="slot.label">
                  <input tmInput [value]="$any(item.parameter)[slot.member] ?? ''" (valueChange)="patch(item, slotPatch(slot.member, $event))" />
                </tm-form-field>
              }
            </div>
            <div class="tm-dashboard-settings__row">
              <tm-form-field class="tm-dashboard-settings__type" [label]="text('parameters.type')">
                <tm-select [value]="item.parameter.type ?? 'String'" (selectionChange)="retype(item, $event)" [aria-label]="text('parameters.type')">
                  @for (type of types; track type) {
                    <tm-option [value]="type" [label]="text('parameters.types.' + type)">{{ text('parameters.types.' + type) }}</tm-option>
                  }
                </tm-select>
              </tm-form-field>
              @if (item.parameter.type === 'Numeric') {
                <tm-form-field [label]="text('parameters.entity')">
                  <tm-select [value]="item.parameter.entity ?? ''" (selectionChange)="patch(item, entityPatch($event))" [aria-label]="text('parameters.entity')">
                    <tm-option value="" [label]="text('parameters.noEntity')">{{ text('parameters.noEntity') }}</tm-option>
                    @for (entity of entities(); track entity.name) {
                      <tm-option [value]="entity.name" [label]="entity.label">{{ entity.label }}</tm-option>
                    }
                  </tm-select>
                </tm-form-field>
              }
              <tm-checkbox [checked]="item.parameter.required === true" (checkedChange)="patch(item, { required: $event || undefined })">{{ text('parameters.required') }}</tm-checkbox>
            </div>

            <!-- Display, and the format fields the type and the display take -->
            @if (displaysOf(item.parameter); as displays) {
              @if (displays.length > 0) {
                <div class="tm-dashboard-settings__row">
                  <tm-form-field [label]="text('parameters.display')">
                    <tm-select [value]="item.parameter.display ?? displays[0]" (selectionChange)="patch(item, { display: $event, format: undefined })" [aria-label]="text('parameters.display')">
                      @for (display of displays; track display) {
                        <tm-option [value]="display" [label]="text('parameters.displays.' + display)">{{ text('parameters.displays.' + display) }}</tm-option>
                      }
                    </tm-select>
                  </tm-form-field>
                  @let display = item.parameter.display ?? displays[0]!;
                  @switch (display) {
                    @case ('monthName') {
                      <ng-container *ngTemplateOutlet="calendar; context: { $implicit: item, viewer: false }" />
                    }
                    @case ('date') {
                      <tm-form-field [label]="text('parameters.dateStyle')">
                        <tm-select [value]="item.parameter.format?.dateStyle ?? 'medium'" (selectionChange)="format(item, { dateStyle: $event })" [aria-label]="text('parameters.dateStyle')">
                          @for (style of dateStyles; track style) {
                            <tm-option [value]="style" [label]="text('parameters.dateStyles.' + style)">{{ text('parameters.dateStyles.' + style) }}</tm-option>
                          }
                        </tm-select>
                      </tm-form-field>
                      <ng-container *ngTemplateOutlet="calendar; context: { $implicit: item, viewer: true }" />
                    }
                    @case ('enum') {}
                    @case ('weekdayName') {}
                    @default {
                      <!-- Decimals and grouping, on a number's displays only: a text, a yes or no and an integer's decimals take none -->
                      @if (item.parameter.type === 'Numeric' && decimalDisplays.has(display)) {
                        <tm-form-field [label]="text('parameters.decimals')" data-format="decimals">
                          <input tmNumber [value]="item.parameter.format?.decimals ?? null" (valueChange)="format(item, { decimals: decimalsOf($event) })" [min]="0" [max]="maxDecimals" [maxDecimals]="0" />
                        </tm-form-field>
                      }
                      @if (item.parameter.type === 'Numeric' && groupedDisplays.has(display)) {
                        <tm-checkbox data-format="grouping" [checked]="item.parameter.format?.grouping !== false" (checkedChange)="format(item, { grouping: $event ? undefined : false })">{{
                          text('parameters.grouping')
                        }}</tm-checkbox>
                      }
                    }
                  }
                </div>
                @if (item.parameter.display === 'enum') {
                  <!-- The labels an enum display shows, value by value -->
                  <fieldset class="tm-dashboard-settings__choices">
                    <legend>{{ text('parameters.choices') }}</legend>
                    @for (choice of item.parameter.format?.choices ?? []; track $index; let index = $index) {
                      <div class="tm-dashboard-settings__row">
                        <tm-form-field [label]="text('parameters.choiceValue')">
                          <input tmInput [value]="'' + choice.value" (valueChange)="choose(item, index, { value: choiceOf($event, item) })" />
                        </tm-form-field>
                        @for (slot of slots(); track slot.member) {
                          <tm-form-field [label]="slot.label">
                            <input tmInput [value]="$any(choice)[slot.member] ?? ''" (valueChange)="choose(item, index, slotPatch(slot.member, $event))" />
                          </tm-form-field>
                        }
                        <button tmButton type="button" variant="ghost" (click)="choose(item, index, null)" [attr.aria-label]="text('parameters.removeChoice', { value: '' + choice.value })">
                          {{ text('remove') }}
                        </button>
                      </div>
                    }
                    <button tmButton type="button" (click)="choose(item, -1, { value: '' })">{{ text('parameters.addChoice') }}</button>
                  </fieldset>
                }
              }
            }

            <!-- Remove: a parameter that tiles bind names them first -->
            @if (confirming() === item.id) {
              <!-- The tiles it feeds; a removal that would leave a required parameter without a source is refused -->
              @let fed = feeds(item.parameter.key);
              <div class="tm-dashboard-settings__confirm" role="alert">
                @if (fed.needing.length > 0) {
                  <p>{{ text('parameters.needed', { label: labelOf(item.parameter), tiles: fed.needing.join(', ') }) }}</p>
                } @else {
                  <p>{{ text('parameters.bound', { label: labelOf(item.parameter), tiles: fed.tiles.join(', ') }) }}</p>
                  <button tmButton class="tm-dashboard-settings__remove-anyway" type="button" variant="danger" (click)="remove(item, true)">
                    {{ text('parameters.removeAnyway') }}
                  </button>
                }
                <button tmButton type="button" (click)="confirming.set(null)">{{ text('parameters.keep') }}</button>
              </div>
            } @else {
              <button tmButton type="button" variant="ghost" class="tm-dashboard-settings__remove" (click)="remove(item, false)" [attr.aria-label]="text('parameters.remove', { label: labelOf(item.parameter) })">
                {{ text('remove') }}
              </button>
            }
          </div>
        </ng-template>
        <ng-template tmReorderEmpty>
          <p class="tm-dashboard-settings__empty">{{ text('parameters.none') }}</p>
        </ng-template>
      </tm-reorder-list>
      <button tmButton type="button" class="tm-dashboard-settings__add" (click)="add()">{{ text('parameters.add') }}</button>
    </section>

    <!-- A calendar select: a month name's, or a date picker's with the viewer's own as its default -->
    <ng-template #calendar let-item let-viewer="viewer">
      <tm-form-field [label]="text('parameters.calendar')">
        <tm-select [value]="item.parameter.format?.calendar ?? (viewer ? '' : 'gc')" (selectionChange)="format(item, { calendar: $event || undefined })" [aria-label]="text('parameters.calendar')">
          @if (viewer) {
            <tm-option value="" [label]="text('parameters.viewerCalendar')">{{ text('parameters.viewerCalendar') }}</tm-option>
          }
          @for (calendar of calendars; track calendar) {
            <tm-option [value]="calendar" [label]="text('parameters.calendars.' + calendar)">{{ text('parameters.calendars.' + calendar) }}</tm-option>
          }
        </tm-select>
      </tm-form-field>
    </ng-template>

    <!-- The edits land as they are made; Done closes -->
    <div tmModalFooter>
      <button tmButton type="button" variant="primary" (click)="ref.close()">{{ text('done') }}</button>
    </div>
  `,
  styles: `
    .tm-dashboard-settings {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .tm-dashboard-settings__parameters,
    .tm-dashboard-settings__item,
    .tm-dashboard-settings__choices {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }
    .tm-dashboard-settings__heading {
      margin: 0;
      color: var(--text-strong);
      font-size: var(--text-sm);
      font-weight: var(--weight-semibold);
    }
    .tm-dashboard-settings__row,
    .tm-dashboard-settings__confirm {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: var(--space-2);
    }
    .tm-dashboard-settings__choices {
      margin: 0;
      padding: 0;
      border: none;
    }
    .tm-dashboard-settings__confirm > p,
    .tm-dashboard-settings__notice {
      flex: 1 1 100%;
      margin: 0;
    }
    .tm-dashboard-settings__error {
      margin: 0;
      color: var(--error);
      font-size: var(--text-xs);
    }
    .tm-dashboard-settings__empty {
      margin: 0;
      color: var(--text-secondary);
    }
    .tm-dashboard-settings__remove,
    .tm-dashboard-settings__add {
      align-self: start;
    }
  `,
})
export class ɵTmDashboardSettings {
  readonly #injector = inject(Injector);
  readonly #l10n: TmLocalization = ɵtmDashboardEditorStrings(this.#injector);
  readonly #entities = inject(TmEntities);
  readonly #launch = inject(TmLaunchCache);
  readonly #permissions = inject(TmPermissions);
  readonly #metadata = inject(ɵTmClientMetadataStore);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;
  readonly #data = inject<TmDashboardSettingsData>(TM_MODAL_DATA);
  readonly #details = this.#data.details;

  /** The modal, which Done closes. */
  protected readonly ref = inject(TmModalRef);

  /** The types, in order. */
  protected readonly types = TYPES;

  /** The calendars. */
  protected readonly calendars = CALENDARS;

  /** The date styles. */
  protected readonly dateStyles = DATE_STYLES;

  /** The displays that take decimals. */
  protected readonly decimalDisplays = ɵTM_REPORT_DECIMAL_DISPLAYS;

  /** The displays that take digit grouping. */
  protected readonly groupedDisplays = ɵTM_REPORT_GROUPED_DISPLAYS;

  /** The most decimals a format takes. */
  protected readonly maxDecimals = ɵTM_REPORT_MAX_DECIMALS;

  /** The tiles a parameter feeds. */
  protected readonly feeds = this.#data.feeds;

  /** The parameters added in this dialog whose type, entity, display and format the user has not set, by item. */
  readonly #fresh = new Set<string>();

  /** The key edit under way: its item, the key it began from, the widgets as they were, which each keystroke rebinds afresh, and the tiles the key fed. */
  #renaming: { readonly id: string; readonly from: string; readonly widgets: TmJson | undefined; readonly tiles: readonly string[] } | null = null;

  /** What the last key edit did to the tiles, under its item; `null` when it did nothing to tell. */
  protected readonly notice = signal<{ readonly id: string; readonly text: string } | null>(null);

  /** The parameter whose removal waits for the user's answer; `null` when none does. */
  protected readonly confirming = signal<string | null>(null);

  /** The parameters, as the list shows them. */
  protected readonly items = signal<readonly TmParameterItem[]>(this.#parse());

  /** The dashboard's own fields: the title per slot, the code and the refresh interval. */
  protected readonly fields = computed(() =>
    ['Title1', 'Title2', 'Title3', 'Code', 'RefreshMinutes'].flatMap((name) => {
      const property = this.#details.descriptor.property(name);
      return property === undefined
        ? []
        : [{ json: property.json, label: property.label, maxLength: property.maxLength ?? null, placeholder: name.startsWith('Title') ? this.#l10n.ɵtext('Core_Dashboard_DefaultTitle')() : '' }];
    }),
  );

  /**
   * A label's content slots: one per slot the tenant has, as the title has,
   * each labelled "Label", with its language's symbol when the tenant has
   * more than one language.
   */
  protected readonly slots = computed(() => {
    const slots = (
      [
        [1, 'Title1', 'label1'],
        [2, 'Title2', 'label2'],
        [3, 'Title3', 'label3'],
      ] as const
    ).filter(([, name]) => this.#details.descriptor.property(name) !== undefined);
    const languages = this.#launch.docs.settings()?.languages ?? [];
    return slots.map(([slot, , member]) => ({
      member,
      label:
        slots.length === 1
          ? this.text('parameters.label')
          : this.text('parameters.labelSlot', { language: languages[slot - 1]?.symbol ?? String(slot) }),
    }));
  });

  /** The searchable lists a number parameter may pick from, by label. */
  protected readonly entities = computed(() =>
    this.#metadata
      .get()
      .entities.filter((summary) => summary.kind === 'stack' && summary.operations.includes('query') && this.#permissions.allows(summary.name, 'query')())
      .map((summary) => ({ name: summary.name, label: this.#entities.label(summary.name, true)() }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  /** Each item's position in the list, by its identity. */
  protected readonly positions: Signal<ReadonlyMap<string, number>> = computed(() => new Map(this.items().map((item, index) => [item.id, index])));

  /**
   * The Save's errors on the parameters, each with the index of the
   * parameter it names: the document's, which is the list's, since an edit
   * clears them; `null` for one that names none.
   */
  readonly #errors = computed(() =>
    (this.node('parametersJson')?.().errors() ?? []).map((error) => {
      const index = (error as { readonly arguments?: { readonly index?: unknown } }).arguments?.index;
      return { message: error.message ?? '', index: typeof index === 'number' && Number.isInteger(index) ? index : null };
    }),
  );

  /** The Save's errors on the parameters that name no parameter in the list, as their messages. */
  protected readonly parametersErrors: Signal<readonly string[]> = computed(() => {
    const count = this.items().length;
    return this.#errors().flatMap((error) => (error.index !== null && error.index >= 0 && error.index < count ? [] : [error.message]));
  });

  /** An item's identity. */
  protected readonly itemKey = (item: TmParameterItem): string => item.id;

  /** An item's label, as the list's handle names it. */
  protected readonly itemLabel = (item: TmParameterItem): string => this.labelOf(item.parameter);

  /** Focuses the control an error points at: on the parameters, the key of the first parameter an error names. */
  constructor() {
    const focus = this.#data.focus;
    if (focus !== undefined) {
      // After the modal's own first focus, which lands once this render is done.
      afterNextRender(
        () =>
          setTimeout(() => {
            const count = untracked(this.items).length;
            const index = focus === 'parametersJson' ? untracked(this.#errors).find((error) => error.index !== null && error.index < count)?.index : undefined;
            // No parameter is at an undefined index, so without an error on one the focus goes to the field.
            const target =
              this.#element.querySelector<HTMLElement>(`[data-index="${String(index)}"] .tm-dashboard-settings__key`) ??
              this.#element.querySelector<HTMLElement>(`[data-field="${focus}"] input, [data-field="${focus}"] button`);
            // Focus brings the parameter into view in the dialog's scroller.
            target?.focus();
          }),
        { injector: this.#injector },
      );
    }
  }

  /**
   * A string under `tm.dashboardEditor`.
   *
   * @param key - Its key.
   * @param params - Its parameters.
   * @returns The text.
   */
  protected text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#l10n.ɵtext(`tm.dashboardEditor.${key}`, params)();
  }

  /**
   * A member of the dashboard in the working copy's form.
   *
   * @param json - The member's JSON name.
   * @returns Its field.
   */
  protected node(json: string): FieldTree<string> {
    return (this.#details.form as unknown as Readonly<Record<string, FieldTree<string>>>)[json]!;
  }

  /**
   * A number member of the dashboard in the working copy's form.
   *
   * @param json - The member's JSON name.
   * @returns Its field.
   */
  protected numberNode(json: string): FieldTree<number | null> {
    return this.node(json) as unknown as FieldTree<number | null>;
  }

  /**
   * A parameter's label in the active content slot, else its key.
   *
   * @param parameter - The parameter.
   * @returns The label.
   */
  protected labelOf(parameter: TmDashboardParameter): string {
    const own = [parameter.label1, parameter.label2, parameter.label3][this.#l10n.contentSlot() - 1] ?? parameter.label1;
    return own?.trim() || parameter.key;
  }

  /**
   * The displays a parameter's type takes: none for a number picked from a list, and for the types without a display.
   *
   * @param parameter - The parameter.
   * @returns The displays, the default first.
   */
  protected displaysOf(parameter: TmDashboardParameter): readonly TmReportDisplay[] {
    return parameter.entity === undefined && parameter.type !== undefined ? (DISPLAYS[parameter.type] ?? []) : [];
  }

  /**
   * The Save's errors on a parameter, as their messages.
   *
   * @param item - The item.
   * @returns The messages; none when no error names it.
   */
  protected errorsOf(item: TmParameterItem): readonly string[] {
    const index = this.positions().get(item.id);
    return this.#errors().flatMap((error) => (error.index === index ? [error.message] : []));
  }

  /**
   * The decimals as a format holds them: a whole number from 0 to the most
   * the server takes; none unsets them.
   *
   * @param value - The value as typed.
   * @returns The decimals; `undefined` for none.
   */
  protected decimalsOf(value: number | null): number | undefined {
    return value === null || !Number.isFinite(value) ? undefined : Math.min(ɵTM_REPORT_MAX_DECIMALS, Math.max(0, Math.round(value)));
  }

  /**
   * A label slot's patch: an empty text unsets it.
   *
   * @param member - The slot's member, such as `label2`.
   * @param text - The text.
   * @returns The patch.
   */
  protected slotPatch(member: string, text: string): TmJsonObject {
    return { [member]: text.trim() === '' ? undefined : text } as TmJsonObject;
  }

  /**
   * The entity's patch: none unsets it, and a list's number shows no display.
   *
   * @param entity - The entity's name; empty for none.
   * @returns The patch.
   */
  protected entityPatch(entity: string): Partial<TmDashboardParameter> {
    return entity === '' ? { entity: undefined } : { entity, display: undefined, format: undefined };
  }

  /**
   * A choice's value as the item's type reads it.
   *
   * @param text - The value as typed.
   * @param item - The item.
   * @returns The value.
   */
  protected choiceOf(text: string, item: TmParameterItem): string | number | boolean {
    return choiceValue(text, item.parameter.type);
  }

  /** Adds a parameter: a text one, keyed after its place, at the end. */
  protected add(): void {
    const taken = new Set(untracked(this.items).map((item) => item.parameter.key.toLowerCase()));
    let index = untracked(this.items).length + 1;
    while (taken.has(`parameter${String(index)}`)) {
      index++;
    }
    const id = `p${String(++items)}`;
    this.#fresh.add(id);
    this.#write([...untracked(this.items), { id, parameter: { key: `Parameter${String(index)}`, type: 'String' } }]);
  }

  /**
   * Changes a parameter's key. A parameter added here whose type the user
   * has not set takes its type, entity, display and format from the first
   * report parameter its key first comes to feed.
   *
   * @param item - The item.
   * @param key - The new key.
   */
  protected rekey(item: TmParameterItem, key: string): void {
    const prefill = this.#fresh.has(item.id) ? this.#data.prefill(key) : null;
    if (prefill !== null) {
      // The first match prefills; later key changes leave what it set.
      this.#fresh.delete(item.id);
    }
    // --- The bindings follow the key, from where they were as the edit began ---
    const from = item.parameter.key;
    const renaming = this.#renaming?.id === item.id ? this.#renaming : { id: item.id, from, widgets: untracked(this.#details.model)['widgets'], tiles: this.feeds(from).tiles };
    const lower = key.toLowerCase();
    // A key that is empty or another parameter's leaves them on the old one, and says so.
    const taken = !lower.trim() || untracked(this.items).some((candidate) => candidate.id !== item.id && candidate.parameter.key.toLowerCase() === lower);
    this.patch(item, prefill === null ? { key } : { key, entity: undefined, display: undefined, format: undefined, ...prefill }, (model) => {
      const before = { ...model, widgets: renaming.widgets ?? null };
      return taken ? before : this.#data.rebind(renaming.from, key, before);
    });
    this.#renaming = renaming;
    this.notice.set(taken && renaming.tiles.length > 0 ? { id: item.id, text: this.text('parameters.stranded', { key: renaming.from, tiles: renaming.tiles.join(', ') }) } : null);
  }

  /**
   * Removes a parameter; one that tiles bind waits for the user's answer, which names them.
   *
   * @param item - The item.
   * @param confirmed - Whether the user already answered.
   */
  protected remove(item: TmParameterItem, confirmed: boolean): void {
    const fed = this.feeds(item.parameter.key);
    if (!confirmed && fed.tiles.length > 0) {
      this.confirming.set(item.id);
      return;
    }
    if (fed.needing.length > 0) {
      return;
    }
    this.confirming.set(null);
    // The bindings that name it go in the same write, so the tiles take their report defaults.
    this.#write(
      untracked(this.items).filter((candidate) => candidate.id !== item.id),
      (model) => this.#data.rebind(item.parameter.key, null, model),
    );
  }

  /**
   * Takes the list's new order.
   *
   * @param next - The items, reordered.
   */
  protected reorder(next: readonly TmParameterItem[]): void {
    this.#write(next);
  }

  /**
   * Changes a parameter's type: its entity, display and format go with the old one.
   *
   * @param item - The item.
   * @param type - The new type.
   */
  protected retype(item: TmParameterItem, type: TmReportParameterType): void {
    this.patch(item, { type, entity: undefined, display: undefined, format: undefined });
  }

  /**
   * Changes a parameter's format members; an unset one leaves, and an empty format goes.
   *
   * @param item - The item.
   * @param changes - The members.
   */
  protected format(item: TmParameterItem, changes: Partial<TmReportFormat>): void {
    const next = Object.fromEntries(Object.entries({ ...item.parameter.format, ...changes }).filter(([, value]) => value !== undefined)) as TmReportFormat;
    this.patch(item, { format: Object.keys(next).length === 0 ? undefined : next });
  }

  /**
   * Changes, adds or removes one of an enum display's choices.
   *
   * @param item - The item.
   * @param index - The choice's place; -1 adds one at the end.
   * @param changes - The members; `null` removes the choice.
   */
  protected choose(item: TmParameterItem, index: number, changes: Partial<TmReportChoice> | TmJsonObject | null): void {
    const choices = [...(item.parameter.format?.choices ?? [])];
    if (changes === null) {
      choices.splice(index, 1);
    } else if (index < 0) {
      choices.push(changes as TmReportChoice);
    } else {
      choices[index] = Object.fromEntries(Object.entries({ ...choices[index], ...changes }).filter(([, value]) => value !== undefined)) as unknown as TmReportChoice;
    }
    this.format(item, { choices: choices.length === 0 ? undefined : choices });
  }

  /**
   * Changes a parameter's members; an unset one leaves.
   *
   * @param item - The item.
   * @param changes - The members.
   * @param also - Another change to the working copy, made in the same write.
   */
  protected patch(item: TmParameterItem, changes: Partial<TmDashboardParameter> | TmJsonObject, also?: (model: TmJsonObject) => TmJsonObject): void {
    // A type, entity, display or format the user sets is the user's: no later key change prefills over it.
    if (['type', 'entity', 'display', 'format'].some((member) => member in changes) && !('key' in changes)) {
      this.#fresh.delete(item.id);
    }
    const parameter = Object.fromEntries(Object.entries({ ...item.parameter, ...changes }).filter(([, value]) => value !== undefined)) as unknown as TmDashboardParameter;
    this.#write(
      untracked(this.items).map((candidate) => (candidate.id === item.id ? { id: item.id, parameter } : candidate)),
      also,
    );
  }

  /**
   * Shows the parameters and writes them to the working copy as their JSON text; none writes no document.
   *
   * @param next - The items.
   * @param also - Another change to the working copy, made in the same write.
   */
  #write(next: readonly TmParameterItem[], also: (model: TmJsonObject) => TmJsonObject = (model) => model): void {
    // Any other edit ends a key edit: the widgets it began from are no longer the working copy's.
    this.#renaming = null;
    this.items.set(next);
    const json = next.length === 0 ? null : JSON.stringify(next.map((item) => item.parameter as unknown as TmJson));
    this.#details.update((model) => also({ ...model, parametersJson: json }));
  }

  /**
   * The working copy's parameters, each with an identity of its own; a document that does not parse has none.
   *
   * @returns The items.
   */
  #parse(): readonly TmParameterItem[] {
    const json = untracked(this.#details.model)['parametersJson'];
    try {
      const parsed = typeof json === 'string' ? (JSON.parse(json) as unknown) : [];
      return Array.isArray(parsed) ? parsed.map((parameter) => ({ id: `p${String(++items)}`, parameter: parameter as TmDashboardParameter })) : [];
    } catch {
      return [];
    }
  }
}
