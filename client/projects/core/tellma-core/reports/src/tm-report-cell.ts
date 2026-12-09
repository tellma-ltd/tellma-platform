// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, ViewEncapsulation, type InputSignal, type Signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TmDisplayName, TmPermissions, TmUrls, type TmDisplayNameParts, type TmJson, type TmReportColumn } from '@tellma/core';
import { TmImage } from '@tellma/core-ui/image';

import { TM_REPORT_HOST } from './tm-report-context';
import { ɵTmReportFormat, ɵtmReportNumeric } from './tm-report-format';

// One value of a report, rendered as the report tables render it (spec 0034
// §5.1): a navigation's display name, linked in a list when the viewer may
// open its target; a text term's active slot; a number in a left-to-right
// isolate at the physical right; an image's 24 × 24 thumbnail; a file's
// name; any other value through its column's display and format.

/** What a cell renders. */
type TmCellView =
  | { readonly kind: 'name'; readonly parts: TmDisplayNameParts; readonly url: string | null }
  | { readonly kind: 'number' | 'text'; readonly text: string }
  | { readonly kind: 'image'; readonly src: string; readonly etag: string; readonly alt: string }
  | null;

/**
 * Renders one value of a report the way its tables do, so a coded report's
 * own component matches them. `row` is the row's cells at the column's
 * ordinals (`table.columnOrdinals[i]`), not the whole row.
 *
 * @example
 * ```html
 * @for (column of result.columns; track $index) {
 *   <tm-report-cell [column]="column" [row]="ordinals[$index].map((o) => row[o])" />
 * }
 * ```
 */
@Component({
  selector: 'tm-report-cell',
  imports: [RouterLink, TmDisplayName, TmImage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-cell', '[class.tm-report-cell--number]': "view()?.kind === 'number'", '[class.tm-report-cell--image]': "view()?.kind === 'image'" },
  template: `
    @if (view(); as cell) {
      @switch (cell.kind) {
        <!-- A navigation: its display name, a link when the viewer may open its target -->
        @case ('name') {
          @if (cell.url) {
            <a class="tm-report-cell__link" tabindex="-1" [routerLink]="cell.url"><tm-display-name [parts]="cell.parts" /></a>
          } @else {
            <tm-display-name [parts]="cell.parts" />
          }
        }
        <!-- A number, isolated left to right -->
        @case ('number') {
          <bdi dir="ltr">{{ cell.text }}</bdi>
        }
        <!-- An image's thumbnail; a warm revisit uses no network -->
        @case ('image') {
          <tm-image mode="view" shape="rect" [src]="cell.src" [etag]="cell.etag" [alt]="cell.alt" [width]="24" [height]="24" [srcForSize]="asIs" />
        }
        @case ('text') {
          {{ cell.text }}
        }
      }
    }
  `,
  styles: `
    .tm-report-cell {
      display: block;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Numbers sit at the physical right in either direction. */
    .tm-report-cell--number {
      text-align: right;
    }

    .tm-report-cell--image {
      display: flex;
      justify-content: center;
    }

    .tm-report-cell__link {
      color: inherit;
    }
  `,
})
export class TmReportCell {
  /** The column the value belongs to. */
  readonly column: InputSignal<TmReportColumn> = input.required<TmReportColumn>();

  /** The row's cells at the column's ordinals: the value, a text term's slots, a navigation's id and names, an image's id and variants, a file's id and name. */
  readonly row: InputSignal<readonly TmJson[]> = input.required<readonly TmJson[]>();

  readonly #format = inject(ɵTmReportFormat);
  readonly #urls = inject(TmUrls);
  readonly #permissions = inject(TmPermissions);
  readonly #host = inject(TM_REPORT_HOST, { optional: true });

  /** A thumbnail's URL, used as built. */
  protected readonly asIs = (src: string): string => src;

  /** What the cell renders; `null` for no value. */
  protected readonly view: Signal<TmCellView> = computed(() => {
    const column = this.column();
    const row = this.row();
    switch (column.kind) {
      case 'Navigation': {
        const parts = this.#format.parts(column, row);
        if (parts === null) {
          return null;
        }
        // A list's columns link to their targets; a summary's keys never do (spec 0034 §5.2, §5.3).
        // The result's kind decides, not the column's role, which spec 0033 leaves open for a
        // summary's keys and a coded report's spec sets.
        const linked =
          this.#host?.result()?.kind === 'List' && column.entity !== undefined && this.#permissions.allows(column.entity, 'details')();
        const id = row[0];
        return { kind: 'name', parts, url: linked && (typeof id === 'number' || typeof id === 'string') ? this.#urls.details(column.entity!, id as number) : null };
      }
      case 'Image': {
        const id = row[0];
        if (typeof id !== 'number' || column.blobKind === undefined) {
          return null;
        }
        // The thumbnail is asked for only when the blob lists it.
        const thumb = String(row[1] ?? '')
          .split(',')
          .some((variant) => variant.trim() === 'thumb');
        return {
          kind: 'image',
          src: this.#urls.blob(column.blobKind, id, thumb ? { variant: 'thumb' } : undefined),
          etag: String(id),
          alt: this.#format.label(column, this.#host?.result()?.root),
        };
      }
      default: {
        const text = this.#format.text(column, row);
        if (text === '') {
          return null;
        }
        return { kind: ɵtmReportNumeric(column) ? 'number' : 'text', text };
      }
    }
  });
}
