// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TmLocalization, tmPinnedBarVisibleKey, TmPreferences } from '@tellma/core';
import { TmTheme, type TmThemeSetting } from '@tellma/core-ui';
import { TmCard } from '@tellma/core-ui/card';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmSwitch } from '@tellma/core-ui/switch';

import { tmRegisterMeStrings } from './tm-me-strings';
import { tmMeTenant } from './tm-me-tenant';

// The body of My settings' Display section (spec 0032 §8.4), in a chunk of
// its own that the hub loads as the section renders: the theme, this
// device's own choice, and the pinned bar, a preference the tenant keeps on
// every device of the user's. Both apply in the click's frame and nothing
// waits on the server, so there is no status: the pinned bar's key is
// curated, so its write goes out at once. A frozen tenant locks the pinned
// bar, which writes to it, and leaves the theme live.

/** The theme's choices, in the order the control offers them. */
const THEMES: readonly TmThemeSetting[] = ['system', 'light', 'dark'];

/**
 * The Display section's body: the theme and the pinned bar, each applied
 * and saved as it changes.
 */
@Component({
  selector: 'tm-me-display',
  imports: [TmCard, TmFormField, TmSegment, TmSegmented, TmSwitch],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-me-display' },
  styles: `
    :host {
      display: block;
      max-inline-size: 36rem;
    }

    .tm-me-display__fields {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
  `,
  template: `
    <tm-card>
      <div class="tm-me-display__fields">
        <!-- The theme: this device's own, always live -->
        <tm-form-field [label]="text('theme')" [hint]="text('deviceHint')">
          <tm-segmented [ariaLabel]="text('theme')" [value]="theme.setting()" (valueChange)="setTheme($event)">
            @for (choice of themes; track choice) {
              <tm-segment [value]="choice" [label]="text(choice)" />
            }
          </tm-segmented>
        </tm-form-field>

        <!-- The pinned bar: the tenant's preference, locked on a frozen tenant -->
        <tm-form-field [hint]="pinnedBarHint()">
          <tm-switch [checked]="pinnedBar()" [disabled]="tenant.frozen()" (checkedChange)="setPinnedBar($event)">{{ text('pinnedBar') }}</tm-switch>
        </tm-form-field>
      </div>
    </tm-card>
  `,
})
export class TmMeDisplay {
  readonly #l10n = inject(TmLocalization);
  readonly #preferences = inject(TmPreferences);

  /** The app's theme. */
  protected readonly theme = inject(TmTheme);

  /** The theme's choices. */
  protected readonly themes = THEMES;

  /** The routed tenant's facts. */
  protected readonly tenant = tmMeTenant();

  /** Whether the pinned bar shows, as the tenant's preference holds it. */
  protected readonly pinnedBar = this.#preferences.get(tmPinnedBarVisibleKey);

  /** The pinned bar's hint, naming the tenant that keeps it. */
  protected readonly pinnedBarHint = computed(() => this.#l10n.ɵtext('tm.admin.me.pinnedBarHint', { tenant: this.tenant.name() })());

  /** Registers the strings the section reads. */
  constructor() {
    tmRegisterMeStrings(this.#l10n);
  }

  /**
   * A string of the hub's words.
   *
   * @param key - The key under `tm.admin.me`.
   * @returns The text.
   */
  protected text(key: string): string {
    return this.#l10n.ɵtext(`tm.admin.me.${key}`)();
  }

  /**
   * Applies a theme on this device.
   *
   * @param setting - The theme chosen; the control never clears it.
   */
  protected setTheme(setting: TmThemeSetting | null): void {
    if (setting !== null) {
      this.theme.set(setting);
    }
  }

  /**
   * Shows or hides the pinned bar, which the tenant's preference saves at once.
   *
   * @param visible - Whether the pinned bar shows.
   */
  protected setPinnedBar(visible: boolean): void {
    this.#preferences.set(tmPinnedBarVisibleKey, visible);
  }
}
