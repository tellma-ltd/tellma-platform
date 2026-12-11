// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness } from '@angular/cdk/testing';

import { TmDashboardEditorHarness } from './tm-dashboard-editor-harness';
import { TmDashboardGridHarness } from './tm-dashboard-grid-harness';

// A stored dashboard's page as a test reads it: whether it shows its grid,
// its editor, its empty state or nothing yet, the empty state's heading and its "Add
// widgets", whether it is presented, and its parameter bar, which renders
// in the details header's band, outside the page's own element.

/** What a dashboard page shows: its grid, its editor in edit and create mode, its empty state, or nothing while the record, the arguments or the editor load. */
export type TmDashboardPageView = 'grid' | 'editor' | 'empty' | 'loading';

/**
 * Harness for a stored dashboard's page, `tm-dashboard-page`, inside the
 * details host.
 *
 * @example
 * ```ts
 * const page = await loader.getHarness(TmDashboardPageHarness);
 * expect(await page.getView()).toBe('grid');
 * expect(await (await page.getGrid())!.getTitles()).toEqual(['Sales by center']);
 * ```
 */
export class TmDashboardPageHarness extends ComponentHarness {
  /** The page's host. */
  static hostSelector = 'tm-dashboard-page';

  /** The empty state, when the dashboard has no widgets; the editor's own empty canvas is the editor's. */
  readonly #empty = this.locatorForOptional('tm-dashboard-page > tm-empty-state');

  /** The empty state's heading. */
  readonly #emptyHeading = this.locatorForOptional('tm-dashboard-page > tm-empty-state .tm-empty-state__heading');

  /** The empty state's "Add widgets". */
  readonly #addWidgets = this.locatorForOptional('tm-dashboard-page > tm-empty-state [tmEmptyStateActions]');

  /** The parameter bar, in the header's band. */
  readonly #bar = this.documentRootLocatorFactory().locatorForOptional('tm-report-parameter-bar');

  /**
   * What the page shows.
   *
   * @returns The grid, the editor, the empty state, or `loading` before any.
   */
  async getView(): Promise<TmDashboardPageView> {
    if ((await this.getGrid()) !== null) {
      return 'grid';
    }
    if ((await this.getEditor()) !== null) {
      return 'editor';
    }
    return (await this.#empty()) === null ? 'loading' : 'empty';
  }

  /**
   * The grid of the dashboard's widgets.
   *
   * @returns The grid's harness; `null` before it renders, and on an empty dashboard.
   */
  getGrid(): Promise<TmDashboardGridHarness | null> {
    return this.locatorForOptional(TmDashboardGridHarness)();
  }

  /**
   * The editor, which shows in edit and create mode once its chunk loads.
   *
   * @returns The editor's harness; `null` in view mode, and while it loads.
   */
  getEditor(): Promise<TmDashboardEditorHarness | null> {
    return this.locatorForOptional(TmDashboardEditorHarness)();
  }

  /**
   * The empty state's heading.
   *
   * @returns The heading; `null` unless the dashboard is empty.
   */
  async getEmptyHeading(): Promise<string | null> {
    const heading = await this.#emptyHeading();
    return heading === null ? null : (await heading.text()).trim();
  }

  /**
   * Whether the empty state offers "Add widgets", which it does to a user who may edit.
   *
   * @returns Whether it does.
   */
  async canAddWidgets(): Promise<boolean> {
    return (await this.#addWidgets()) !== null;
  }

  /** Clicks the empty state's "Add widgets", which enters edit mode. */
  async addWidgets(): Promise<void> {
    const button = await this.#addWidgets();
    if (button === null) {
      throw new Error('The dashboard page offers no "Add widgets".');
    }
    await button.click();
  }

  /**
   * Whether the page is in present mode.
   *
   * @returns Whether it is.
   */
  async isPresenting(): Promise<boolean> {
    return (await this.host()).hasClass('tm-dashboard-page--presenting');
  }

  /**
   * Whether the parameter bar shows, which it does when the dashboard declares parameters.
   *
   * @returns Whether it does.
   */
  async hasParameterBar(): Promise<boolean> {
    return (await this.#bar()) !== null;
  }

  /**
   * Whether the parameter bar shows its compact Parameters button rather than its fields, as in present mode.
   *
   * @returns Whether it does; `false` without a bar.
   */
  async isParameterBarCompact(): Promise<boolean> {
    const compact = await this.documentRootLocatorFactory().locatorForOptional('tm-report-parameter-bar .tm-report-parameter-bar__compact')();
    return compact !== null;
  }
}
