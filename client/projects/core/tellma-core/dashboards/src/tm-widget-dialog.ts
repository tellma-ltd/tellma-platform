// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { NgComponentOutlet } from '@angular/common';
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
  type Type,
} from '@angular/core';
import { FormField, type FieldTree } from '@angular/forms/signals';
import {
  TmEntities,
  TmLocalization,
  type TmDashboardParameter,
  type TmJson,
  type TmJsonObject,
  type TmLazyComponent,
  type TmPropertyDescriptor,
  type TmReportParameter,
} from '@tellma/core';
import type { TmDetailsContext } from '@tellma/core/details';
import { TmReportParameterField } from '@tellma/core/reports';
import { TM_UI_TRANSLATE } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { TM_MODAL_DATA, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';
import { TmNumber } from '@tellma/core-ui/number';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmOption, TmSelect } from '@tellma/core-ui/select';

import type { TmTileReport } from './tm-dashboard-context';
import { ɵtmDashboardEditorStrings } from './tm-dashboard-editor-strings';
import { ɵtmWidgetSources } from './tm-bind-widget-arguments';
import { tmDashboardModel } from './tm-dashboard-model';
import type { TmWidgetSettingsEditorInputs } from './tm-widget-context';
import { ɵtmRefusedSource } from './tm-widget-report';

// A widget's dialog (spec 0035 §13.4), a chunk of its own the editor opens
// in a modal. It edits the widget's row in the working copy as the user
// types, so its controls show the Save's errors; the editor puts the copy
// back when anything but Done closes it. It holds
// the title and description per content slot, the refresh
// interval, a type's own settings editor, and, for a report widget, where
// each of the report's parameters takes its value from: the dashboard
// parameter of the same key, another dashboard parameter, a fixed value, or
// the report's default. A source the Save would refuse is marked on its
// row as the server's rule has it (spec 0035 §5.3 rule 3), and the Save's
// own errors on the widget's settings show on the row they name, or above
// the rows.

/** What the editor gives a widget's dialog. */
export interface TmWidgetDialogData {
  /** The record's context, whose working copy the dialog edits. */
  readonly details: TmDetailsContext<TmJsonObject>;
  /** The widget's row among the working copy's widgets. */
  readonly index: number;
  /** A report widget's report; `null` for any other type. */
  readonly report: TmTileReport | null;
  /** The type's settings editor, if it has one. */
  readonly settingsEditor?: TmLazyComponent;
  /** The member whose control takes focus as the dialog opens, such as `title2`. */
  readonly focus?: string;
}

/** Where a report parameter takes its value from. */
type TmSource = 'same' | 'parameter' | 'fixed' | 'default';

/** A report parameter's row: its parameter, its source, and the binding behind it. */
interface TmBindingRow {
  /** The report's parameter. */
  readonly parameter: TmReportParameter;
  /** Its label. */
  readonly label: string;
  /** Where its value comes from. */
  readonly source: TmSource;
  /** The dashboard parameter of the same key, if any. */
  readonly same: TmDashboardParameter | undefined;
  /** The dashboard parameter it names, under `parameter`. */
  readonly named: string | null;
  /** Its fixed value, under `fixed`. */
  readonly value: TmJson | undefined;
  /** Whether "Report default" is refused: the parameter is required and has no default. */
  readonly needsValue: boolean;
  /** The message the row shows: the Save's error on it, else why its source would be refused; `null` for none. */
  readonly error: string | null;
}

/**
 * A JSON object, as it is.
 *
 * @param value - The value.
 * @returns The object; `null` for any other value.
 */
function objectOf(value: unknown): TmJsonObject | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as TmJsonObject) : null;
}

/**
 * The value of a key in a record, ignoring the key's case.
 *
 * @param record - The record.
 * @param key - The key.
 * @returns The key as the record spells it, if it has one.
 */
function spelled(record: Readonly<Record<string, unknown>>, key: string): string | undefined {
  return Object.keys(record).find((name) => name.toLowerCase() === key.toLowerCase());
}

/**
 * A widget's dialog. Internal: the dashboard editor opens it in a modal.
 */
@Component({
  selector: 'tm-widget-dialog',
  imports: [FormField, NgComponentOutlet, TmButton, TmFormField, TmInput, TmModalFooter, TmNumber, TmOption, TmReportParameterField, TmSegment, TmSegmented, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-widget-dialog' },
  template: `
    <!-- A Save's errors on a report widget's settings that name no parameter row, at the top -->
    @for (message of unpinned(); track $index) {
      <p class="tm-widget-dialog__error" role="alert" tabindex="-1">{{ message }}</p>
    }

    <!-- The title and the description, per content slot -->
    @for (field of texts(); track field.json) {
      <tm-form-field [label]="field.label()" [attr.data-field]="field.json">
        <input tmInput [formField]="node(field.json)" [attr.maxlength]="field.maxLength" />
      </tm-form-field>
    }

    <!-- Refresh: the dashboard's interval, or the widget's own -->
    <div class="tm-widget-dialog__refresh" data-field="refreshMinutes">
      <tm-segmented [ariaLabel]="text('widget.refresh')" [value]="ownInterval() ? 'every' : 'default'" (valueChange)="interval($event)">
        <tm-segment value="default" [label]="dashboardDefault()" />
        <tm-segment value="every" [label]="text('widget.every')" />
      </tm-segmented>
      @if (ownInterval()) {
        <tm-form-field [label]="text('widget.minutes')">
          <input tmNumber [formField]="minutes()" [maxDecimals]="0" />
        </tm-form-field>
      }
    </div>

    <!-- The type's own settings, which write the widget's settings -->
    @if (settingsEditor(); as editor) {
      <div class="tm-widget-dialog__settings" data-field="settingsJson">
        <ng-container *ngComponentOutlet="editor; inputs: editorInputs()" />
      </div>
    }

    @if (settingsFailed()) {
      <p class="tm-widget-dialog__note" role="alert">{{ text('widget.settingsFailed') }}</p>
    }

    <!-- A report widget's parameters: where each takes its value from, with a Save's error on the row it names -->
    @if (bindings().length > 0) {
      <fieldset class="tm-widget-dialog__parameters" data-field="settingsJson">
        <legend>{{ text('widget.parameters') }}</legend>
        @for (row of bindings(); track row.parameter.key) {
          <div class="tm-widget-dialog__binding" [attr.data-parameter]="row.parameter.key">
            <tm-form-field [label]="row.label" [error]="row.error ?? ''">
              <tm-select [value]="row.source" (selectionChange)="choose(row, $event)" [invalid]="row.error !== null">
                @if (row.same) {
                  <tm-option value="same" [label]="text('widget.same', { label: labelOf(row.same) })" />
                }
                <tm-option value="parameter" [label]="text('widget.parameter')" />
                <tm-option value="fixed" [label]="text('widget.fixed')" />
                <tm-option value="default" [label]="text('widget.reportDefault')" />
              </tm-select>
            </tm-form-field>
            @if (row.source === 'parameter') {
              @if (declared().length === 0) {
                <p class="tm-widget-dialog__note">{{ text('widget.noParameter', { label: row.label }) }}</p>
              } @else {
                <tm-form-field [label]="text('widget.which', { label: row.label })">
                  <tm-select [value]="row.named ?? undefined" (selectionChange)="bind(row.parameter.key, { parameter: $event })">
                    @for (parameter of declared(); track parameter.key) {
                      <tm-option [value]="parameter.key" [label]="labelOf(parameter)" />
                    }
                  </tm-select>
                </tm-form-field>
              }
            } @else if (row.source === 'fixed') {
              <tm-report-parameter-field [parameter]="row.parameter" [value]="row.value" (committed)="bind(row.parameter.key, { value: $event })" />
            }
          </div>
        }
      </fieldset>
    }

    <!-- The edits land as they are made; Done keeps them, and any other way out puts back what they changed -->
    <div tmModalFooter>
      <button tmButton type="button" (click)="ref.close()">{{ cancel() }}</button>
      <button tmButton type="button" variant="primary" (click)="ref.close(true)">{{ text('done') }}</button>
    </div>
  `,
  styles: `
    .tm-widget-dialog,
    .tm-widget-dialog__parameters {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }
    .tm-widget-dialog__refresh,
    .tm-widget-dialog__binding {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: var(--space-2);
    }
    .tm-widget-dialog__parameters {
      margin: 0;
      padding: 0;
      border: none;
    }
    .tm-widget-dialog__parameters > legend {
      margin-block-end: var(--space-2);
      padding: 0;
      color: var(--text-strong);
      font-weight: var(--weight-semibold);
    }
    .tm-widget-dialog__error {
      margin: 0;
      color: var(--error);
    }
    .tm-widget-dialog__note {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-xs);
    }
  `,
})
export class ɵTmWidgetDialog {
  readonly #injector = inject(Injector);
  readonly #l10n: TmLocalization = ɵtmDashboardEditorStrings(this.#injector);
  readonly #entities = inject(TmEntities);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;
  readonly #data = inject<TmWidgetDialogData>(TM_MODAL_DATA);

  /** The modal, which Done closes with `true`. */
  protected readonly ref = inject<TmModalRef<boolean>>(TmModalRef);

  /** Cancel's label. */
  protected readonly cancel = inject(TM_UI_TRANSLATE)('confirm.cancel');

  /** The record's context. */
  readonly #details = this.#data.details;

  /** Whether the widget takes the settings editor's writes: until the dialog closes other than by its Done, which puts its edits back. */
  #live = true;

  /** The widget's row in the working copy. */
  readonly #row: Signal<TmJsonObject> = computed(() => {
    const rows = this.#details.model()['widgets'];
    return (Array.isArray(rows) ? (rows[this.#data.index] as TmJsonObject | undefined) : undefined) ?? {};
  });

  /** The widget row's descriptor. */
  readonly #descriptor = (() => {
    const child = this.#details.descriptor.child('Widgets');
    return child === undefined ? undefined : this.#entities.get(child.entity);
  })();

  /** The type's settings editor, once its chunk loads. */
  protected readonly settingsEditor = signal<Type<unknown> | null>(null);

  /** Whether the settings editor's chunk failed to load. */
  protected readonly settingsFailed = signal(false);

  /** The report parameters whose "Report default" the user chose and was refused, by key. */
  protected readonly refused = signal<ReadonlySet<string>>(new Set());

  /** The title's and the description's controls, one per slot the tenant has. */
  protected readonly texts = computed(() =>
    ['Title1', 'Title2', 'Title3', 'Description1', 'Description2', 'Description3'].flatMap((name) => {
      // A member the row does not hold has no control.
      const property: TmPropertyDescriptor | undefined = this.#descriptor?.property(name);
      return property === undefined || !(property.json in this.#row()) ? [] : [{ json: property.json, label: property.label, maxLength: property.maxLength ?? null }];
    }),
  );

  /** The dashboard's parameters. */
  protected readonly declared: Signal<readonly TmDashboardParameter[]> = computed(() => tmDashboardModel(this.#details.model()).parameters);

  /** Whether the widget refreshes on its own interval. */
  protected readonly ownInterval = computed(() => typeof this.#row()['refreshMinutes'] === 'number');

  /** "Dashboard default ({n} min)", or "(never)" when the dashboard never refreshes. */
  protected readonly dashboardDefault = computed(() => {
    const minutes = this.#details.model()['refreshMinutes'];
    return this.text('widget.dashboardDefault', { n: typeof minutes === 'number' ? String(minutes) : 'never' });
  });

  /** The widget's settings, parsed; `null` when it has none or they do not parse. */
  readonly #settings: Signal<TmJsonObject | null> = computed(() => {
    const json = this.#row()['settingsJson'];
    try {
      return typeof json === 'string' ? objectOf(JSON.parse(json)) : null;
    } catch {
      return null;
    }
  });

  /** The settings editor's inputs: the settings, and the write it calls. */
  protected readonly editorInputs: Signal<Readonly<Record<string, unknown>>> = computed(
    () =>
      ({
        settings: this.#settings(),
        change: (settings: TmJson | null) => {
          if (this.#live) {
            this.#writeSettings(() => settings);
          }
        },
      }) satisfies TmWidgetSettingsEditorInputs,
  );

  /** The Save's errors on the widget's settings, each with the report parameter it names, if any. */
  readonly #errors = computed(() =>
    (this.#data.report === null ? [] : this.node('settingsJson')().errors()).map((error) => ({
      message: error.message ?? '',
      key: ((error as { readonly arguments?: { readonly key?: unknown } }).arguments?.key ?? null) as string | null,
    })),
  );

  /** The Save's errors on the widget's settings that name no parameter row. */
  protected readonly unpinned = computed(() => {
    const keys = new Set((this.#data.report?.parameters ?? []).map((parameter) => parameter.key.toLowerCase()));
    return this.#errors().flatMap((error) => (error.key !== null && keys.has(error.key.toLowerCase()) ? [] : [error.message]));
  });

  /** Each report parameter's row. */
  protected readonly bindings: Signal<readonly TmBindingRow[]> = computed(() => {
    const declared = this.declared();
    const bindings = (objectOf(this.#settings()?.['bindings']) ?? {}) as Readonly<Record<string, Readonly<Record<string, TmJson>> | null>>;
    const parameters = this.#data.report?.parameters ?? [];
    const stored = 'id' in (this.#data.report?.ref ?? {});
    const sources = new Map(ɵtmWidgetSources(parameters, this.#settings(), declared));
    const errors = this.#errors();
    const refused = this.refused();
    return parameters.map((parameter) => {
      const name = spelled(bindings, parameter.key);
      const binding = name === undefined ? null : bindings[name];
      const same = declared.find((candidate) => candidate.key.toLowerCase() === parameter.key.toLowerCase());
      const named = typeof binding?.['parameter'] === 'string' ? binding['parameter'] : null;
      const value = binding?.['value'];
      const source: TmSource = binding?.['unbound'] === true ? 'default' : value !== undefined ? 'fixed' : named !== null ? 'parameter' : same === undefined ? 'default' : 'same';
      const needsValue = parameter.required === true && parameter.default === undefined && parameter.hasDefault !== true;
      const label = this.labelOf(parameter);
      // The Save's own error first; else the server's rule: a stored report's fixed value must not be
      // empty, and a parameter without a default needs a fixed value or a required dashboard parameter.
      const saved = errors.find((error) => error.key?.toLowerCase() === parameter.key.toLowerCase())?.message;
      const rule = refused.has(parameter.key)
        ? 'widget.needsValue'
        : !ɵtmRefusedSource(parameter, sources.get(parameter.key), stored)
          ? null
          : source === 'fixed'
            ? 'widget.needsFixed'
            : 'widget.needsValue';
      return {
        parameter,
        label,
        source,
        same,
        named,
        value,
        needsValue,
        error: saved ?? (rule === null ? null : this.text(rule, { label })),
      };
    });
  });

  /** Loads the type's settings editor, and focuses the control an error points at. */
  constructor() {
    void this.ref.closed.then((result) => (this.#live = result.via === 'api' && result.value === true));
    const load = this.#data.settingsEditor;
    if (load !== undefined) {
      void load().then(
        (module) => this.settingsEditor.set(typeof module === 'function' ? module : module.default),
        () => this.settingsFailed.set(true),
      );
    }
    const focus = this.#data.focus;
    if (focus !== undefined) {
      afterNextRender(
        () => {
          // A settings error that names a parameter focuses that row's source; another one, the first message at the top.
          const key = focus === 'settingsJson' ? untracked(this.#errors).find((error) => error.key !== null)?.key : undefined;
          const row = key === undefined || key === null ? null : this.#element.querySelector<HTMLElement>(`[data-parameter="${CSS.escape(key)}" i] [tabindex]`);
          const top = focus === 'settingsJson' ? this.#element.querySelector<HTMLElement>('.tm-widget-dialog__error') : null;
          const target = row ?? top ?? this.#element.querySelector<HTMLElement>(`[data-field="${focus}"] input, [data-field="${focus}"] [tabindex], [data-field="${focus}"] button`);
          // After the modal's own first focus, which lands once this render is done.
          setTimeout(() => target?.focus());
        },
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
   * A member of the widget's row in the working copy's form.
   *
   * @param json - The member's JSON name.
   * @returns Its field.
   */
  protected node(json: string): FieldTree<string> {
    const rows = (this.#details.form as unknown as Readonly<Record<string, Readonly<Record<number, Readonly<Record<string, FieldTree<unknown>>>>>>>)['widgets'];
    return rows![this.#data.index]![json] as FieldTree<string>;
  }

  /** The refresh interval's field. */
  protected readonly minutes = computed(() => this.node('refreshMinutes') as unknown as FieldTree<number | null>);

  /**
   * A parameter's label, in the active content slot, else its key.
   *
   * @param parameter - The parameter.
   * @returns The label.
   */
  protected labelOf(parameter: TmReportParameter | TmDashboardParameter): string {
    const slot = this.#l10n.contentSlot();
    const own = [parameter.label1, parameter.label2, parameter.label3][slot - 1] ?? parameter.label1;
    return own?.trim() || (parameter.labelKey === undefined ? parameter.key : this.#l10n.ɵtext(parameter.labelKey)());
  }

  /**
   * Switches between the dashboard's interval and the widget's own, which starts at the dashboard's or 15 minutes.
   *
   * @param choice - The choice.
   */
  protected interval(choice: string | null): void {
    const fallback = untracked(this.#details.model)['refreshMinutes'];
    this.#writeRow({ refreshMinutes: choice === 'every' ? (typeof fallback === 'number' ? fallback : 15) : null });
  }

  /**
   * Chooses where a parameter takes its value from: "Same as" stores no
   * binding; "Dashboard parameter…" names the first one until the user
   * picks; "Fixed value" starts empty; "Report default" stores unbound, or
   * no binding when no same-key parameter exists, and is refused inline for
   * a required parameter without a default.
   *
   * @param row - The parameter's row.
   * @param source - The new source.
   */
  protected choose(row: TmBindingRow, source: TmSource): void {
    const refuse = source === 'default' && row.needsValue;
    this.refused.update((refused) => {
      const next = new Set(refused);
      if (refuse) {
        next.add(row.parameter.key);
      } else {
        next.delete(row.parameter.key);
      }
      return next;
    });
    if (refuse) {
      return;
    }
    switch (source) {
      case 'same':
        this.bind(row.parameter.key, null);
        break;
      case 'parameter':
        this.bind(row.parameter.key, { parameter: row.named ?? untracked(this.declared)[0]?.key ?? row.parameter.key });
        break;
      case 'fixed':
        this.bind(row.parameter.key, { value: row.value ?? null });
        break;
      default:
        this.bind(row.parameter.key, row.same === undefined ? null : { unbound: true });
    }
  }

  /**
   * Writes a parameter's binding into the widget's settings.
   *
   * @param key - The report parameter's key.
   * @param binding - The binding; `null` for none.
   */
  protected bind(key: string, binding: TmJsonObject | null): void {
    this.#writeSettings((settings) => {
      const bindings: Record<string, TmJson> = { ...objectOf(settings?.['bindings']) };
      const name = spelled(bindings, key);
      if (name !== undefined) {
        delete bindings[name];
      }
      if (binding !== null) {
        bindings[key] = binding;
      }
      const next: Record<string, TmJson> = { ...settings };
      if (Object.keys(bindings).length > 0) {
        next['bindings'] = bindings;
      } else {
        delete next['bindings'];
      }
      return Object.keys(next).length > 0 ? next : null;
    });
  }

  /**
   * Writes the widget's settings, as their JSON text.
   *
   * @param recipe - Takes the current settings and returns the next; `null` for none.
   */
  #writeSettings(recipe: (settings: TmJsonObject | null) => TmJson | null): void {
    const next = recipe(untracked(this.#settings));
    this.#writeRow({ settingsJson: next === null ? null : JSON.stringify(next) });
  }

  /**
   * Writes members of the widget's row in the working copy.
   *
   * @param patch - The members.
   */
  #writeRow(patch: TmJsonObject): void {
    const index = this.#data.index;
    this.#details.update((model) => {
      const rows = Array.isArray(model['widgets']) ? (model['widgets'] as readonly TmJsonObject[]) : [];
      return { ...model, widgets: rows.map((row, at) => (at === index ? { ...row, ...patch } : row)) };
    });
  }
}
