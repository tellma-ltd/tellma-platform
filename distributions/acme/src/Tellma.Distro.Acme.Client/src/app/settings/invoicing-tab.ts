// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TmServerText } from '@tellma/core';
import { injectTmSettings, TmSettingField } from '@tellma/core/admin';
import { TmDetailsKit } from '@tellma/core/details';

// Acme's own body for the settings page's Invoicing section (spec 0032 §7.5):
// the numbering keys in one card, then the next invoice number they make,
// which follows the working copy as the user types, so the administrator
// sees the effect of a prefix or a padding before saving it.

/** The serial number the preview pads: an example, not a stored count. */
const EXAMPLE_SERIAL = '42';

/** The most digits a serial number pads to, as the padding key's own check allows. */
const MAX_PADDING = 12;

/**
 * The next invoice number a prefix and a padding make: the prefix, then
 * the example serial number padded with leading zeros. A padding that is
 * not a whole number pads nothing, and one past the key's range pads to
 * its end, so a value still being typed never draws a runaway line.
 *
 * @param prefix - The prefix's value; anything but a string adds nothing.
 * @param padding - The padding's value.
 * @returns The invoice number.
 */
export function acmeNextInvoiceNumber(prefix: unknown, padding: unknown): string {
  const digits = typeof padding === 'number' && Number.isInteger(padding) ? Math.min(Math.max(padding, 0), MAX_PADDING) : 0;
  return `${typeof prefix === 'string' ? prefix : ''}${EXAMPLE_SERIAL.padStart(digits, '0')}`;
}

/**
 * The Invoicing section's body: the invoice prefix and padding, each a settings
 * field that the page's modes and grants govern, and a line with the next
 * invoice number they make. The settings page loads it with the section, in a
 * chunk of its own.
 */
@Component({
  selector: 'acme-invoicing-tab',
  imports: [TmDetailsKit, TmSettingField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The preview spans the card's grid below the two fields, in the card's secondary ink. */
    .acme-invoicing-tab__preview {
      grid-column: 1 / -1;
      margin: 0;
      color: var(--text-secondary);
      font-family: var(--font-ui);
      font-size: var(--field-font-size);
    }
  `,
  template: `
    <!-- The numbering keys, then the next invoice number they make, which follows the working copy. -->
    <tm-details-card [titleKey]="numbering">
      <tm-setting-field key="acme.invoicing.prefix" />
      <tm-setting-field key="acme.invoicing.padding" />
      <p class="acme-invoicing-tab__preview">{{ next() }}</p>
    </tm-details-card>
  `,
})
export default class InvoicingTab {
  /** The settings page's context, whose form holds the working copy. */
  readonly #settings = injectTmSettings();

  /** The server's strings, which hold the preview's message. */
  readonly #text = inject(TmServerText);

  // A key spelled in the class, not the template, so the server's audit of its strings sees it used.
  /** The numbering card's title: a key of the server's strings. */
  protected readonly numbering = 'Acme_Settings_Numbering';

  /** The next invoice number the working copy's prefix and padding make. */
  protected readonly preview = computed(() =>
    acmeNextInvoiceNumber(this.#settings.entry('acme.invoicing.prefix')?.().value(), this.#settings.entry('acme.invoicing.padding')?.().value()),
  );

  /** The preview's line, "Next invoice number: INV-00042", in the user's language. */
  protected readonly next = computed(() => this.#text.message('Acme_Settings_NextNumber', { number: this.preview() })());
}
