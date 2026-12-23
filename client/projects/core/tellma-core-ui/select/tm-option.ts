// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  booleanAttribute,
  Component,
  computed,
  inject,
  input,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';

import { TmOptionGroup } from './tm-option-group';

/**
 * One selectable option of a `tm-select` or `tm-multi-select`. Displays
 * one property, captures another: `value` is what lands in the model; the
 * projected content is what the user sees, and an option without content
 * shows its `label`.
 *
 * tm-option holds DATA + the content template; the real `[ngOption]` row is
 * rendered by the select inside its listbox (aria's Option directive must
 * be a listbox descendant in the SAME view — DI does not cross content
 * projection). Typeahead reads ONLY the `label` input (aria has no
 * textContent fallback), so when `label` is omitted the select derives it
 * from the rendered row text.
 *
 * An option inside a `tm-option-group` is drawn under that group's heading.
 *
 * @tmGroup form-control
 */
@Component({
  selector: 'tm-option',
  template: `<ng-template #content><ng-content>{{ label() }}</ng-content></ng-template>`,
})
export class TmOption<T> {
  /** The domain value captured into the model when this option is chosen. */
  readonly value = input.required<T>();
  /**
   * Explicit typeahead/search label; derived from the rendered row
   * text when omitted. Providing it also lets a CLOSED trigger resolve its
   * label before the panel ever rendered.
   */
  readonly label = input<string | undefined>(undefined);
  /** Disables the option: it stays visible but cannot be activated. */
  readonly disabled = input(false, { transform: booleanAttribute });

  /** The projected display content, stamped into the panel by tm-select. */
  readonly contentTemplate = viewChild.required<TemplateRef<unknown>>('content');

  /**
   * Written by tm-select after the row renders (textContent fallback).
   *
   * @tmWiring
   */
  readonly derivedText = signal('');

  /**
   * The label in effect for typeahead and trigger resolution: `label`, else the derived text.
   *
   * @tmWiring
   */
  readonly effectiveLabel = computed(() => this.label() ?? this.derivedText());

  /** The group this option is declared in, or `null` for an ungrouped option. */
  readonly group: TmOptionGroup | null = inject(TmOptionGroup, { optional: true });
}
