// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmEntities, TmUrls, type TmValueDescriptor } from '@tellma/core';
import { TmRelativeTime } from '@tellma/core-ui/relative-time';
import { TmField, TmFieldView } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';

// The fields the Exports and Imports pages share (spec 0032 §11): the
// resource, the stored entity name shown as the entity's plural label and
// linked to its search page when it is a stack, as the label alone for a
// child surface (reachable only as a drill-through list), or as stored for
// an entity the app does not know; and the expiry, "in 6 days" beside the
// date and time. Both are view-only, as the pages are.

/**
 * The value descriptor of a field's property, for the empty value's dash.
 *
 * @param property - The field's property.
 * @returns The descriptor, or `null` when the field has none.
 */
function descriptorOf(property: unknown): TmValueDescriptor | null {
  return typeof property === 'object' && property !== null && 'type' in property ? (property as TmValueDescriptor) : null;
}

/**
 * The `Resource` field of an export or an import: the entity's plural
 * label, linked to its search page when it has one. Internal: the Exports
 * and Imports pages' layouts render it.
 */
@Component({
  selector: 'tm-transfer-resource',
  imports: [RouterLink, TmField, TmFieldView, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }
  `,
  template: `
    <tm-field path="Resource">
      <ng-template tmFieldView let-value let-property="property">
        @if (entityOf(value); as entity) {
          @if (entity.url !== null) {
            <!-- A stack: its plural label, opening its search page. -->
            <a [routerLink]="entity.url">{{ entity.label }}</a>
          } @else {
            <!-- A child surface, which has no search page of its own: its plural label alone. -->
            <span>{{ entity.label }}</span>
          }
        } @else if (textOf(value); as text) {
          <!-- An entity the app does not know: the name as stored, left to right. -->
          <span dir="ltr">{{ text }}</span>
        } @else if (descriptor(property); as known) {
          <tm-value [property]="known" [value]="null" />
        }
      </ng-template>
    </tm-field>
  `,
})
export class ɵTmTransferResource {
  readonly #entities = inject(TmEntities);
  readonly #urls = inject(TmUrls);

  /** The value descriptor of the field's property. */
  protected readonly descriptor = descriptorOf;

  /**
   * A known entity's plural label, and its search page when it is a stack:
   * a child surface's segment names only a drill-through list, which no
   * URL reaches without its owner's payload.
   *
   * @param value - The stored entity name.
   * @returns The label and the URL (`null` for none), or `null` for no value or an entity the app does not know.
   */
  protected entityOf(value: unknown): { readonly url: string | null; readonly label: string } | null {
    const name = this.textOf(value);
    const summary = name === null ? undefined : this.#entities.summary(name);
    if (summary === undefined) {
      return null;
    }
    const url = summary.kind === 'stack' && summary.segment ? this.#urls.search(summary.name) : null;
    return { url, label: this.#entities.label(summary.name, true)() };
  }

  /**
   * The stored name.
   *
   * @param value - The value.
   * @returns The name, or `null` for none.
   */
  protected textOf(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
  }
}

/**
 * The `ExpiresAt` field of an export or an import: how long until the row
 * is deleted, such as "in 6 days", beside the date and time. Internal: the
 * Exports and Imports pages' layouts render it.
 */
@Component({
  selector: 'tm-transfer-expiry',
  imports: [TmField, TmFieldView, TmRelativeTime, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    .tm-transfer-expiry {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-2);
    }

    .tm-transfer-expiry__date {
      color: var(--text-secondary);
    }
  `,
  template: `
    <tm-field path="ExpiresAt">
      <ng-template tmFieldView let-value let-property="property">
        @if (instantOf(value); as instant) {
          <!-- How long until the row goes, then when. -->
          <span class="tm-transfer-expiry">
            <tm-relative-time [value]="instant" textStyle="long" />
            @if (descriptor(property); as known) {
              <span class="tm-transfer-expiry__date"><tm-value [property]="known" [value]="instant" /></span>
            }
          </span>
        } @else if (descriptor(property); as known) {
          <tm-value [property]="known" [value]="null" />
        }
      </ng-template>
    </tm-field>
  `,
})
export class ɵTmTransferExpiry {
  /** The value descriptor of the field's property. */
  protected readonly descriptor = descriptorOf;

  /**
   * The stored instant.
   *
   * @param value - The value.
   * @returns The instant, as ISO 8601, or `null` for none.
   */
  protected instantOf(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
  }
}
