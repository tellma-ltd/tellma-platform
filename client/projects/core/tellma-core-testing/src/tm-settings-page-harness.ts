// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BaseHarnessFilters, ComponentHarness, HarnessPredicate, type TestElement } from '@angular/cdk/testing';
import { type TmMenuHarness, TmMenuTriggerHarness } from '@tellma/core-ui-testing';

import { TmDetailsPageHarness } from './tm-details-page-harness';

// The harness of @tellma/core/admin's settings page: its details page (the
// toolbar, the summary, the notice), its nav's sections (a column of links
// from md up, a menu of them below), the unknown category's message, the route's forbidden view, and each key's field: its label,
// its value, the Default chip, the lock, its control, and Reset to default.

/** The filters a setting field's harness takes. */
export interface TmSettingFieldHarnessFilters extends BaseHarnessFilters {
  /** The key's name, such as `acme.invoicing.prefix`. */
  readonly key?: string;
}

/** Harness for one settings key's field, `tm-setting-field`. */
export class TmSettingFieldHarness extends ComponentHarness {
  /** The field's selector. */
  static hostSelector = 'tm-setting-field';

  /**
   * A predicate for a field by its key.
   *
   * @param options - The filters.
   * @returns The predicate.
   */
  static with(options: TmSettingFieldHarnessFilters = {}): HarnessPredicate<TmSettingFieldHarness> {
    return new HarnessPredicate(TmSettingFieldHarness, options).addOption('key', options.key, async (harness, key) => (await harness.getKey()) === key);
  }

  /** The key's name. */
  async getKey(): Promise<string> {
    return (await (await this.host()).getAttribute('data-tm-setting')) ?? '';
  }

  /** The label's text, without the Default chip. */
  async getLabel(): Promise<string> {
    const label = await this.locatorForOptional('.tm-setting-field__label, label')();
    const chip = await this.locatorForOptional('.tm-setting-field__default')();
    const text = label === null ? '' : (await label.text()).trim();
    const chipText = chip === null ? '' : (await chip.text()).trim();
    return chipText !== '' && text.endsWith(chipText) ? text.slice(0, -chipText.length).trim() : text;
  }

  /** The view's value text, as the value box shows it; empty in edit mode. */
  async getValueText(): Promise<string> {
    const box = await this.locatorForOptional('.tm-setting-field__box')();
    return box === null ? '' : (await box.text()).trim();
  }

  /** Whether the Default chip shows: a key at its default. */
  async isDefault(): Promise<boolean> {
    const chip = await this.locatorForOptional('.tm-setting-field__default--shown')();
    return chip !== null;
  }

  /** Whether the key shows its lock: edit mode, without its category's Save. */
  async isLocked(): Promise<boolean> {
    return (await this.locatorForOptional('.tm-setting-field__lock')()) !== null;
  }

  /** Whether the key shows its editor. */
  async isEditing(): Promise<boolean> {
    return (await this.locatorForOptional('tm-field-editor')()) !== null;
  }

  /** The editor's text control: its input or text area, or `null` when it has none. */
  async getControl(): Promise<TestElement | null> {
    return this.locatorForOptional('tm-field-editor textarea, tm-field-editor input:not([type="hidden"]):not([type="checkbox"])')();
  }

  /**
   * Types into the editor's text control, replacing its text, as the user does.
   *
   * @param text - The text.
   * @throws Error when the editor has no text control.
   */
  async setText(text: string): Promise<void> {
    const control = await this.getControl();
    if (control === null) {
      throw new Error(`The setting ${await this.getKey()} has no text control.`);
    }
    await control.clear();
    if (text !== '') {
      await control.sendKeys(text);
    }
    await control.blur();
  }

  /** Whether Reset to default shows. */
  async canReset(): Promise<boolean> {
    return (await this.locatorForOptional('.tm-setting-field__reset-button--shown')()) !== null;
  }

  /** The accessible name of Reset to default. */
  async getResetLabel(): Promise<string | null> {
    return (await this.locatorFor('.tm-setting-field__reset-button')()).getAttribute('aria-label');
  }

  /**
   * Clicks Reset to default.
   *
   * @throws Error when it does not show.
   */
  async reset(): Promise<void> {
    if (!(await this.canReset())) {
      throw new Error(`The setting ${await this.getKey()} offers no reset.`);
    }
    await (await this.locatorFor('.tm-setting-field__reset-button')()).click();
  }

  /**
   * Clicks one of a secret's buttons by its text, such as Replace, Clear or Keep current.
   *
   * @param text - The button's text.
   * @throws Error when no such button shows.
   */
  async clickSecret(text: string): Promise<void> {
    const buttons = await this.locatorForAll('.tm-setting-field-edit__secret button')();
    for (const button of buttons) {
      if ((await button.text()).trim() === text) {
        return button.click();
      }
    }
    throw new Error(`The setting ${await this.getKey()} shows no "${text}" button.`);
  }
}

/** The button that opens the sections' menu, below md. */
const SECTIONS_MENU = new HarnessPredicate(TmMenuTriggerHarness, { selector: '.tm-section-nav__menu-button' });

/** Harness for the settings page, `tm-settings-page`. */
export class TmSettingsPageHarness extends ComponentHarness {
  /** The page's selector. */
  static hostSelector = 'tm-settings-page';

  /** The details page, with its toolbar, notice and summary; `null` while the forbidden view shows. */
  async getDetailsPage(): Promise<TmDetailsPageHarness | null> {
    return this.locatorForOptional(TmDetailsPageHarness)();
  }

  /** Whether the route's forbidden view shows: the user may read no category. */
  async isForbidden(): Promise<boolean> {
    return (await this.locatorForOptional('tm-route-error')()) !== null;
  }

  /** The unknown category's message, or `null` while a section shows. */
  async getUnknownMessage(): Promise<string | null> {
    const message = await this.locatorForOptional('.tm-settings-layout__unknown p')();
    return message === null ? null : (await message.text()).trim();
  }

  /** The unknown category's link to the first section, or `null`. */
  async getFirstSectionLink(): Promise<TestElement | null> {
    return this.locatorForOptional('.tm-settings-layout__unknown a')();
  }

  /** The sections' names in the nav, in order; one whose fields hold an error reads "{name}, has errors". */
  async getSections(): Promise<string[]> {
    const links = await this.#links();
    if (links.length > 0) {
      return Promise.all(links.map((link) => this.#name(link)));
    }
    return this.#inMenu((menu) => menu.getItemLabels());
  }

  /** The name of the section the nav marks as the current one, or `null`. */
  async getCurrentSection(): Promise<string | null> {
    for (const link of await this.#links()) {
      if ((await link.getAttribute('aria-current')) === 'page') {
        return this.#name(link);
      }
    }
    // Below md the menu's rows say which is current.
    return (await this.locatorForOptional('.tm-section-nav__nav')()) !== null
      ? null
      : this.#inMenu(async (menu) => {
          for (const item of await menu.getItems()) {
            if ((await (await item.host()).getAttribute('aria-current')) === 'page') {
              return item.getText();
            }
          }
          return null;
        });
  }

  /**
   * Opens a section from the nav, as a click on its link does.
   *
   * @param name - The section's name, as `getSections` gives it.
   * @throws Error when the nav has no such section.
   */
  async openSection(name: string): Promise<void> {
    const links = await this.#links();
    for (const link of links) {
      if ((await this.#name(link)) === name) {
        return link.click();
      }
    }
    if (links.length > 0) {
      throw new Error(`The settings page has no section "${name}".`);
    }
    const trigger = await this.locatorFor(SECTIONS_MENU)();
    await trigger.open();
    await (await trigger.getMenu()).clickItem(name);
  }

  /** The nav's links, from md up; none below it, where a menu holds them. */
  async #links(): Promise<TestElement[]> {
    return this.locatorForAll('.tm-section-nav__link')();
  }

  /**
   * A link's accessible name: what a screen reader says of a section with an error replaces its label.
   *
   * @param link - The link.
   * @returns The name.
   */
  async #name(link: TestElement): Promise<string> {
    return (await link.text({ exclude: '[aria-hidden="true"]' })).trim();
  }

  /**
   * Reads the sections' menu, opening it for the reading.
   *
   * @typeParam R - What is read.
   * @param read - The reading.
   * @returns What it read.
   */
  async #inMenu<R>(read: (menu: TmMenuHarness) => Promise<R>): Promise<R> {
    const trigger = await this.locatorFor(SECTIONS_MENU)();
    await trigger.open();
    const result = await read(await trigger.getMenu());
    await trigger.close();
    return result;
  }

  /**
   * A key's field in the shown section.
   *
   * @param key - The key's name.
   * @returns The field, or `null` when no section visited so far holds it.
   */
  async getField(key: string): Promise<TmSettingFieldHarness | null> {
    return this.locatorForOptional(TmSettingFieldHarness.with({ key }))();
  }

  /** The shown section's cards' titles, in order, the untitled ones left out. */
  async getCardTitles(): Promise<string[]> {
    const titles = await this.locatorForAll('.tm-settings-layout__section:not([hidden]) .tm-card__heading')();
    return Promise.all(titles.map(async (title) => (await title.text()).trim()));
  }
}
