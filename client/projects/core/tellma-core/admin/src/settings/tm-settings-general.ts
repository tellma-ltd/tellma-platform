// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, effect, inject, Injector, untracked } from '@angular/core';
import { TmEntities, TmLocalization } from '@tellma/core';
import { TmDetailsKit } from '@tellma/core/details';

import { TmCalendarField, TmDigitsField, TmLanguageField, TmRegionField, TmTimeZoneField } from '../locale/tm-locale-fields';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { TmSettingsCategory } from './tm-settings-category';
import { injectTmSettings } from './tm-settings-context';
import type { TmSettingsModel } from './tm-settings-diff';

// The General tab (spec 0032 §7.5): five cards over the tenant's typed row
// (the organization's names, one per content language; the content
// languages; the calendars; the time zone; and the default region and
// digits, each falling back as the app's formats do), then the General
// category's keys by group. A content language's change asks for
// confirmation as soon as the user makes it: another language for a filled
// position, or clearing the second or third one; Cancel restores the
// previous value. A new language's name field appears once the save lands,
// since the descriptors follow the tenant's shape.

/** The content languages' members, in position order. */
const LANGUAGES = ['primaryLanguage', 'secondaryLanguage', 'tertiaryLanguage'] as const;

/** One content language's member. */
type TmLanguageMember = (typeof LANGUAGES)[number];

/** Each position's word, under `tm.admin.settingsPage`. */
const POSITIONS: Readonly<Record<TmLanguageMember, string>> = {
  primaryLanguage: 'positionPrimary',
  secondaryLanguage: 'positionSecondary',
  tertiaryLanguage: 'positionTertiary',
};

/**
 * The General settings' body: the organization's names, the content
 * languages with their change and removal confirmations, the calendars,
 * the time zone and the default formats, then the General keys by group.
 *
 * @example
 * ```html
 * <tm-settings-general />
 * ```
 */
@Component({
  selector: 'tm-settings-general',
  imports: [TmCalendarField, TmDetailsKit, TmDigitsField, TmLanguageField, TmRegionField, TmSettingsCategory, TmTimeZoneField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-settings-general' },
  styles: `
    /* The cards stack with the band's gap between them. */
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    /* The hint takes its card's full width, under the fields it speaks of, inside the card's padding. */
    .tm-settings-general__hint {
      grid-column: 1 / -1;
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--field-hint-font-size);
      line-height: var(--leading-snug);
    }
  `,
  template: `
    <!-- The organization's name, one field per content language -->
    <tm-details-card titleKey="tm.admin.settingsPage.organization">
      <tm-field path="Name" />
    </tm-details-card>
    <!-- The content languages; the second and third are optional -->
    <tm-details-card titleKey="tm.admin.settingsPage.languages">
      <tm-language-field path="PrimaryLanguage" scope="offered" />
      <tm-language-field path="SecondaryLanguage" scope="offered" [defaultLabel]="none()" />
      <tm-language-field path="TertiaryLanguage" scope="offered" [defaultLabel]="none()" />
      <p class="tm-settings-general__hint">{{ languagesHint() }}</p>
    </tm-details-card>
    <!-- The calendars; the second is optional -->
    <tm-details-card titleKey="tm.admin.settingsPage.calendars">
      <tm-calendar-field path="PrimaryCalendar" scope="registered" />
      <tm-calendar-field path="SecondaryCalendar" scope="registered" [defaultLabel]="none()" />
    </tm-details-card>
    <tm-details-card titleKey="tm.admin.settingsPage.timeZone">
      <tm-time-zone-field path="TimeZone" />
    </tm-details-card>
    <!-- The tenant's default formats: a region falls back to the language's, digits to the region's -->
    <tm-details-card titleKey="tm.admin.settingsPage.formats">
      <tm-region-field path="Region" scope="offered" [defaultLabel]="languageDefault()" />
      <tm-digits-field path="Digits" scope="offered" [defaultLabel]="regionDefault()" />
    </tm-details-card>
    <!-- The General category's keys, by group -->
    <tm-settings-category category="general" />
  `,
})
export class TmSettingsGeneral {
  readonly #settings = injectTmSettings();
  readonly #details = this.#settings.details;
  readonly #l10n = inject(TmLocalization);
  readonly #entities = inject(TmEntities);
  readonly #injector = inject(Injector);

  /** The optional fields' first option. */
  protected readonly none = this.#text('none');

  /** The region's first option. */
  protected readonly languageDefault = this.#text('languageDefault');

  /** The digits' first option. */
  protected readonly regionDefault = this.#text('regionDefault');

  /** The Languages card's hint. */
  protected readonly languagesHint = this.#text('languagesHint');

  /** The languages as last confirmed in this edit, or `null` outside edit mode. */
  #confirmed: Readonly<Record<TmLanguageMember, string | null>> | null = null;

  /** Whether a confirmation is open, so a second change waits for it. */
  #asking = false;

  /** Registers the strings, and asks for a confirmation of each content language's change as it is made. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);

    // --- Each language change in edit mode asks at once ---
    effect(() => {
      const mode = this.#details.mode();
      const model = this.#details.model();
      const current = languagesOf(model);
      untracked(() => {
        if (mode !== 'edit') {
          this.#confirmed = null;
          return;
        }
        // The edit's first values are confirmed as they stand.
        this.#confirmed ??= current;
        if (!this.#asking) {
          void this.#ask();
        }
      });
    });
  }

  /**
   * Asks about the first position whose language moved from a filled value,
   * one at a time: Change languages confirms it, Cancel restores the
   * previous value. A language added to an empty position needs no answer.
   */
  async #ask(): Promise<void> {
    const confirmed = this.#confirmed;
    if (confirmed === null) {
      return;
    }
    const current = languagesOf(untracked(this.#details.model));
    const member = LANGUAGES.find((candidate) => current[candidate] !== confirmed[candidate]);
    if (member === undefined) {
      return;
    }
    const from = confirmed[member];
    const to = current[member];
    if (from === null) {
      this.#confirmed = { ...confirmed, [member]: to };
      return this.#ask();
    }
    this.#asking = true;
    try {
      const yes = await this.#question(member, from, to);
      if (this.#confirmed === null || untracked(this.#details.mode) !== 'edit') {
        return;
      }
      if (yes) {
        this.#confirmed = { ...this.#confirmed, [member]: to };
      } else {
        // Cancel restores the previous value.
        this.#details.update((model) => ({ ...model, [member]: from }));
      }
    } finally {
      this.#asking = false;
    }
    await this.#ask();
  }

  /**
   * The confirmation of one position's change.
   *
   * @param member - The position's member.
   * @param from - The language before.
   * @param to - The language now, `null` when cleared.
   * @returns Whether the user confirmed it.
   */
  async #question(member: TmLanguageMember, from: string, to: string | null): Promise<boolean> {
    const { TmConfirm } = await import('@tellma/core-ui/confirm');
    const text = (key: string, params?: Readonly<Record<string, unknown>>): string => untracked(this.#l10n.ɵtext(`tm.admin.settingsPage.${key}`, params));
    // A language reads as the value set names it, else as its code.
    const name = (code: string): string => {
      const label = this.#entities.loaded() ? this.#entities.enum('core.Language')?.label(code) : undefined;
      return (label === undefined ? '' : untracked(label)) || code;
    };
    const confirm = this.#injector.get(TmConfirm);
    if (to === null) {
      // Clearing the second or third language hides and later erases its names.
      return confirm.confirm({
        title: text('removeLanguageTitle', { language: name(from) }),
        message: text('removeLanguageMessage', { language: name(from) }),
        confirmLabel: text('changeLanguages'),
        cancelLabel: text('cancel'),
        destructive: true,
      });
    }
    const position = text(POSITIONS[member]);
    return confirm.confirm({
      title: text('changeLanguageTitle', { position, from: name(from), to: name(to) }),
      message: text('changeLanguageMessage', { position, to: name(to) }),
      confirmLabel: text('changeLanguages'),
      cancelLabel: text('cancel'),
    });
  }

  /**
   * A string of the settings page.
   *
   * @param key - Its key under `tm.admin.settingsPage`.
   * @returns It, in the active language.
   */
  #text(key: string): ReturnType<TmLocalization['ɵtext']> {
    return computed(() => this.#l10n.ɵtext(`tm.admin.settingsPage.${key}`)());
  }
}

/**
 * The content languages of a working copy.
 *
 * @param model - The working copy.
 * @returns Each position's language, `null` when empty.
 */
function languagesOf(model: TmSettingsModel): Readonly<Record<TmLanguageMember, string | null>> {
  return {
    primaryLanguage: model.primaryLanguage ?? null,
    secondaryLanguage: model.secondaryLanguage ?? null,
    tertiaryLanguage: model.tertiaryLanguage ?? null,
  };
}
