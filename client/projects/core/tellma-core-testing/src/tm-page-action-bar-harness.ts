// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness, HarnessPredicate } from '@angular/cdk/testing';
import { TmButtonHarness, TmMenuHarness } from '@tellma/core-ui-testing';

// The harness of @tellma/core/details's `tm-page-action-bar`: the compact
// header's end, and a page's own outside the details host. It reads the
// buttons of the primary actions and drives them and the More actions menu
// as a user would.

/** Harness for `tm-page-action-bar`: the page's primary actions as buttons, and the More actions menu. */
export class TmPageActionBarHarness extends ComponentHarness {
  /** The selector of the action bar. */
  static hostSelector = 'tm-page-action-bar';

  /** Whether the bar's buttons have loaded: they render just after the first frame. */
  async isLoaded(): Promise<boolean> {
    return (await this.locatorForOptional('tm-page-action-bar-view')()) !== null;
  }

  /** The buttons' names, in order: each one's label, or its accessible name while it shows its icon alone. */
  async getButtonNames(): Promise<string[]> {
    const buttons = await this.locatorForAll('[data-tm-action]')();
    return Promise.all(buttons.map(async (button) => (await button.getAttribute('aria-label')) ?? (await button.text()).trim()));
  }

  /** The ids of the actions the bar shows as buttons, in order. */
  async getButtonIds(): Promise<string[]> {
    const buttons = await this.locatorForAll('[data-tm-action]')();
    return Promise.all(buttons.map(async (button) => (await button.getAttribute('data-tm-action')) ?? ''));
  }

  /**
   * An action's button, or `null` while the bar does not show it, as below
   * the small breakpoint past the first two.
   *
   * @param id - The page action's id, such as `report.refresh`.
   * @returns Its harness.
   */
  async getButton(id: string): Promise<TmButtonHarness | null> {
    return this.locatorForOptional(new HarnessPredicate(TmButtonHarness, { selector: `[data-tm-action="${id}"]` }))();
  }

  /** Whether the bar shows its More actions trigger: some menu action, or a primary one it has no room for, exists. */
  async hasMenu(): Promise<boolean> {
    return (await this.locatorForOptional('.tm-page-action-bar__more')()) !== null;
  }

  /**
   * Opens the More actions menu. Fails when the bar does not show it.
   *
   * @returns The open menu.
   */
  async openMenu(): Promise<TmMenuHarness> {
    const trigger = await this.locatorFor(new HarnessPredicate(TmButtonHarness, { selector: '.tm-page-action-bar__more' }))();
    await trigger.click();
    return this.documentRootLocatorFactory().locatorFor(TmMenuHarness)();
  }
}
