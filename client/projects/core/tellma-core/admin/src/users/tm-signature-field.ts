// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal } from '@angular/core';
import { TmLocalization, TmUrls } from '@tellma/core';
import { TmDetailsKit, TmFieldGroup } from '@tellma/core/details';
import { TmIcon } from '@tellma/core-ui/icon';
import ImageGlyph from 'lucide/dist/esm/icons/image.mjs';

import { tmRegisterAdminStrings } from '../tm-admin-strings';

// A user's signature (spec 0032 §4.7): the kit's image field, whose view
// draws the image on a fixed light paper box, 480 × 220 px with a 1 px
// border, the paper token in both themes, so dark ink stays visible in the
// dark theme. An empty signature shows the paper's box as an empty image
// editor draws it, a subtle fill with the image glyph, so the tab keeps its
// shape and reads the same in both modes. Edit mode keeps the kit's image
// editor, in a box of the paper's size. Where 480 px do not fit, both modes
// narrow the paper with its ratio; the field takes every column of its card,
// so the paper has the card's whole width.

/** The paper's size, which the editor's box takes too. */
const PAPER = { width: 480, height: 220 } as const;

/** The blob kind a user's signature is stored under. */
const SIGNATURE_KIND = 'user-signature';

/**
 * A signature field in a details layout: the image on a light paper box in
 * view mode, the kit's image editor in edit mode.
 *
 * @example
 * ```html
 * <tm-signature-field path="Signature" />
 * ```
 */
@Component({
  selector: 'tm-signature-field',
  imports: [TmDetailsKit, TmIcon],
  hostDirectives: [TmFieldGroup],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The paper: light in every theme, so the ink shows. */
    .tm-signature-field__paper {
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      inline-size: 480px;
      max-inline-size: 100%;
      aspect-ratio: 480 / 220;
      border: var(--border-width) solid var(--border-default);
      border-radius: var(--radius-sm);
      background: var(--surface-paper);
      overflow: hidden;
    }

    /* No signature: the box as an empty tm-image draws it, a subtle fill with the muted image glyph, no paper. */
    .tm-signature-field__paper--empty {
      --icon-size: var(--image-glyph-size);

      border: none;
      border-radius: var(--image-radius);
      background: var(--surface-subtle);
      color: var(--text-muted);
    }

    .tm-signature-field__paper img {
      max-inline-size: 100%;
      max-block-size: 100%;
      object-fit: contain;
    }
  `,
  template: `
    <tm-field [path]="path()" [labelKey]="labelKey()" [imageSize]="paper" [span]="2">
      <!-- View: the image on the paper, or the empty box with the image glyph -->
      <ng-template tmFieldView let-value>
        @if (srcOf(value); as src) {
          <span class="tm-signature-field__paper"><img [src]="src" [alt]="alt()" /></span>
        } @else {
          <span class="tm-signature-field__paper tm-signature-field__paper--empty" role="img" [attr.aria-label]="none()">
            <tm-icon [svg]="imageIcon" />
          </span>
        }
      </ng-template>
    </tm-field>
  `,
})
export class TmSignatureField {
  readonly #urls = inject(TmUrls);
  readonly #l10n = inject(TmLocalization);

  /** The signature's navigation, such as `Signature`. */
  readonly path: InputSignal<string> = input.required<string>();

  /** The label's key; the navigation's label when omitted. */
  readonly labelKey: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The paper's size, which the editor's box takes too. */
  protected readonly paper = PAPER;

  /** The image's text alternative. */
  protected readonly alt = computed(() => this.#l10n.ɵtext('tm.admin.users.signature')());

  /** The empty box's text alternative. */
  protected readonly none = computed(() => this.#l10n.ɵtext('tm.admin.users.noSignature')());

  /** The glyph the empty box shows, as an empty image editor shows it. */
  protected readonly imageIcon = ImageGlyph;

  /** Registers the strings. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
  }

  /**
   * The image's URL: the related blob's, or the id's when the read returned none.
   *
   * @param value - The related blob, or its id.
   * @returns The URL, or `null` when there is no signature.
   */
  protected srcOf(value: unknown): string | null {
    const id = typeof value === 'number' ? value : typeof value === 'object' && value !== null ? (value as { readonly id?: unknown }).id : null;
    return typeof id === 'number' ? this.#urls.blob(SIGNATURE_KIND, id) : null;
  }
}
