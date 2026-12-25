// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { booleanAttribute, ChangeDetectionStrategy, Component, inject, input, type InputSignal, type InputSignalWithTransform, signal } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TmLocalization, type TmValueDescriptor } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmInput } from '@tellma/core-ui/input';
import { TmField, TmFieldEdit, TmFieldView } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';

import { tmRegisterAdminStrings } from '../tm-admin-strings';

// A details field over a JSON text column (spec 0032 §9, §11), such as a
// schedule's arguments or an export's or an import's request. View mode
// shows the JSON indented, in the mono face, left to right whatever the
// page's direction, and cut to six lines with Show all when it is longer;
// text that does not parse shows as stored. Edit mode is a six-row mono
// text area, left to right, bound to the field: the platform's value
// editors have no control for a JSON column, and the text is kept as typed,
// so a declaration's `tmJsonTextSchema` check says when it does not parse.
// Show all and Show less are the settings page's, which the entry point's
// own strings already carry.

/** The lines a value shows before Show all. */
const COLLAPSED_LINES = 6;

/**
 * A JSON text field: in view mode the value indented, mono and left to
 * right, collapsed beyond six lines; in edit mode a six-row mono text area.
 *
 * @example
 * ```html
 * <tm-details-card><tm-json-field path="ArgumentsJson" [span]="2" /></tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-json-field',
  imports: [FormField, TmButton, TmField, TmFieldEdit, TmFieldView, TmInput, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    .tm-json-field__text {
      margin: 0;
      overflow-x: auto;
      font-family: var(--font-mono);
      font-size: var(--text-sm);
      white-space: pre;
    }

    /* Six lines, the rest behind Show all. */
    .tm-json-field__text--collapsed {
      max-block-size: calc(6 * 1lh);
      overflow-y: hidden;
    }

    .tm-json-field__toggle {
      margin-block-start: var(--space-1);
    }

    /* The edit side's text area: the mono face, as the view shows the JSON. */
    .tm-json-field__input {
      font-family: var(--font-mono);
    }
  `,
  template: `
    <tm-field [path]="path()" [span]="span()" [readonly]="readonly()">
      <ng-template tmFieldView let-value let-property="property">
        @if (textOf(value); as text) {
          <!-- The JSON, indented and left to right, cut to six lines until Show all. -->
          <pre class="tm-json-field__text" dir="ltr" [class.tm-json-field__text--collapsed]="long(text) && !expanded()">{{ text }}</pre>
          @if (long(text)) {
            <button
              tmButton
              class="tm-json-field__toggle"
              type="button"
              size="sm"
              variant="ghost"
              [attr.aria-expanded]="expanded()"
              (click)="expanded.set(!expanded())"
            >
              {{ expanded() ? showLess() : showAll() }}
            </button>
          }
        } @else if (descriptorOf(property); as descriptor) {
          <!-- No value: the details view's dash. -->
          <tm-value [property]="descriptor" [value]="null" />
        }
      </ng-template>
      <!-- Edit and create mode: the text as typed, six rows, mono and left to right. -->
      <ng-template tmFieldEdit let-field let-label="label">
        <textarea tmInput class="tm-input--boxed tm-json-field__input" rows="6" dir="ltr" spellcheck="false" [formField]="textField(field)" [attr.aria-label]="label"></textarea>
      </ng-template>
    </tm-field>
  `,
})
export class TmJsonField {
  readonly #l10n = inject(TmLocalization);

  /** The field's path, PascalCase and relative to the record, such as `ArgumentsJson`. */
  readonly path: InputSignal<string> = input.required<string>();

  /** The grid columns the field spans; one by default. */
  readonly span: InputSignal<1 | 2 | undefined> = input<1 | 2 | undefined>(undefined);

  /** Whether the field takes no input in edit mode, such as a built-in record's. */
  readonly readonly: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** Whether a long value shows whole. */
  protected readonly expanded = signal(false);

  /** "Show all". */
  protected readonly showAll = this.#l10n.ɵtext('tm.admin.settingsPage.showAll');

  /** "Show less". */
  protected readonly showLess = this.#l10n.ɵtext('tm.admin.settingsPage.showLess');

  /** Registers the strings, which the toggle reads. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
  }

  /**
   * A value's text: JSON indented by two spaces, or the stored text when it
   * does not parse.
   *
   * @param value - The stored value.
   * @returns The text, or `null` for no value.
   */
  protected textOf(value: unknown): string | null {
    if (typeof value !== 'string' || value.trim() === '') {
      return null;
    }
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }

  /**
   * Whether a text is longer than the collapsed lines.
   *
   * @param text - The text.
   * @returns Whether it is.
   */
  protected long(text: string): boolean {
    return text.split('\n').length > COLLAPSED_LINES;
  }

  /**
   * The value descriptor of the field's property, for the empty value's dash.
   *
   * @param property - The field's property.
   * @returns The descriptor, or `null` when the field has none.
   */
  protected descriptorOf(property: unknown): TmValueDescriptor | null {
    return typeof property === 'object' && property !== null && 'type' in property ? (property as TmValueDescriptor) : null;
  }

  /**
   * The field as the text area binds it: a JSON column's value is its text.
   *
   * @param field - The field the edit template receives.
   * @returns The same field, typed as text.
   */
  protected textField(field: FieldTree<unknown>): FieldTree<string> {
    return field as FieldTree<string>;
  }
}
