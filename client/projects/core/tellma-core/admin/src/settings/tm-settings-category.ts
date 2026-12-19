// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal } from '@angular/core';
import { TmDetailsKit } from '@tellma/core/details';

import { TmSettingField } from './tm-setting-field';
import { ɵTmSettingsPageState } from './tm-settings-context';
import { tmSettingGroups } from './tm-settings-keys';

// A settings tab's generic body (spec 0032 §7.5): one card per group of
// the category's keys, the keys without a group in the untitled first one,
// and a field per key in registry order. A group's title is its string key,
// else its name's last segment humanized.

/**
 * A settings category's keys as cards: the untitled card of the keys
 * without a group first, then one titled card per group, each key a
 * `tm-setting-field`.
 *
 * @example
 * ```html
 * <tm-settings-category category="invoicing" />
 * ```
 */
@Component({
  selector: 'tm-settings-category',
  imports: [TmDetailsKit, TmSettingField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-settings-category' },
  styles: `
    /* The cards stack with the band's gap between them. */
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
  `,
  template: `
    @for (group of groups(); track group.name) {
      <!-- One card per group; the untitled card has no header. -->
      <tm-details-card [titleKey]="group.titleKey ?? undefined" [titleFallback]="group.titleFallback ?? undefined">
        @for (key of group.keys; track key.name) {
          <tm-setting-field [key]="key.name" />
        }
      </tm-details-card>
    }
  `,
})
export class TmSettingsCategory {
  readonly #state = inject(ɵTmSettingsPageState);

  /** The category, such as `invoicing`. */
  readonly category: InputSignal<string> = input.required<string>();

  /** The category's cards. */
  protected readonly groups = computed(() => tmSettingGroups([...this.#state.access.keys().values()], this.category()));
}
