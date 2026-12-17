// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness } from '@angular/cdk/testing';
import { TmGridHarness, TmPagerHarness } from '@tellma/core-ui-testing';

/** What a report host's output shows. */
export type TmReportHostView = 'skeleton' | 'output' | 'component' | 'state' | 'error';

/** A report host's footer, as it reads. */
export interface TmReportHostFooter {
  /** The row range and count, such as "1–200 of 1,214 rows"; `null` when the mode shows none. */
  readonly rows: string | null;
  /** "Updated {time}". */
  readonly updated: string;
  /** The stale marker's accessible name; `null` while the result is current. */
  readonly stale: string | null;
  /** The note on omitted totals; `null` when none shows. */
  readonly totalsOmitted: string | null;
}

/**
 * Harness for the report host, `tm-report-host`: its output's view and
 * state, its table, its footer and its actions.
 *
 * @example
 * ```ts
 * const host = await loader.getHarness(TmReportHostHarness);
 * expect(await host.getState()).toBe('waiting');
 * expect(await host.getRows()).toEqual([['East', '1,200.50']]);
 * ```
 */
export class TmReportHostHarness extends ComponentHarness {
  /** The selector of the `tm-report-host` element. */
  static hostSelector = 'tm-report-host';

  /** The output's box. */
  readonly #output = this.locatorFor('.tm-report-host__output');
  /** The first-load skeleton. */
  readonly #skeleton = this.locatorForOptional('.tm-report-host__skeleton');
  /** The output's body. */
  readonly #body = this.locatorForOptional('.tm-report-host__body');
  /** A report state. */
  readonly #state = this.locatorForOptional('tm-empty-state[data-state]');
  /** The platform's error state. */
  readonly #error = this.locatorForOptional('tm-error-state');
  /** The reloading bar's indicator, rendered while it shows. */
  readonly #bar = this.locatorForOptional('.tm-report-host__bar[role="progressbar"]');
  /** The state's message line. */
  readonly #message = this.locatorForOptional('.tm-report-host__message');
  /** The state's heading. */
  readonly #heading = this.locatorForOptional('tm-empty-state[data-state] .tm-empty-state__heading');
  /** The state's action. */
  readonly #action = this.locatorForOptional('tm-empty-state[data-state] button');
  /** Cancel, after two seconds. */
  readonly #cancel = this.locatorForOptional('.tm-report-host__slow button');
  /** The notice strip's text. */
  readonly #notice = this.locatorForOptional('.tm-report-host__notice-text');
  /** The footer. */
  readonly #footer = this.locatorForOptional('.tm-report-host__footer');
  /** The footer's row range. */
  readonly #rows = this.locatorForOptional('.tm-report-host__rows');
  /** The footer's time. */
  readonly #updated = this.locatorForOptional('.tm-report-host__updated time');
  /** The stale marker. */
  readonly #stale = this.locatorForOptional('.tm-report-host__stale');
  /** The omitted-totals note. */
  readonly #totals = this.locatorForOptional('.tm-report-host__totals');
  /** The table's grid. */
  readonly #grid = this.locatorForOptional(TmGridHarness);
  /** The built-in table renderer. */
  readonly #table = this.locatorForOptional('tm-report-table');
  /** The footer's pager. */
  readonly #pager = this.locatorForOptional(TmPagerHarness);

  /**
   * The host's status.
   *
   * @returns `waiting`, `loading`, `ready` or `error`.
   */
  async getStatus(): Promise<string | null> {
    return (await this.host()).getAttribute('data-status');
  }

  /**
   * What the output shows.
   *
   * @returns The view.
   */
  async getView(): Promise<TmReportHostView> {
    if ((await this.#skeleton()) !== null) {
      return 'skeleton';
    }
    if ((await this.#state()) !== null) {
      return 'state';
    }
    if ((await this.#error()) !== null) {
      return 'error';
    }
    return (await this.#table()) === null && (await this.#body()) !== null ? 'component' : 'output';
  }

  /**
   * The report state the output shows, such as `waiting`, `no-data` or `measure`.
   *
   * @returns The state; `null` when none shows.
   */
  async getState(): Promise<string | null> {
    return (await (await this.#state())?.getAttribute('data-state')) ?? null;
  }

  /**
   * The shown state's heading.
   *
   * @returns The heading; `null` when no state shows.
   */
  async getStateHeading(): Promise<string | null> {
    const heading = await this.#heading();
    return heading === null ? null : (await heading.text()).trim();
  }

  /**
   * The shown state's line under its heading.
   *
   * @returns The line; `null` when it has none.
   */
  async getStateMessage(): Promise<string | null> {
    const message = await this.#message();
    return message === null ? null : (await message.text()).trim();
  }

  /** Clicks the shown state's action, such as Run again. */
  async clickStateAction(): Promise<void> {
    await (await this.#action())?.click();
  }

  /**
   * Whether the held output is dimmed under the reloading bar.
   *
   * @returns Whether it reloads.
   */
  async isReloading(): Promise<boolean> {
    const body = await this.#body();
    return body !== null && (await body.hasClass('tm-report-host__body--reloading'));
  }

  /**
   * Whether the reloading bar shows.
   *
   * @returns Whether it shows.
   */
  async isBarShown(): Promise<boolean> {
    return (await this.#bar()) !== null;
  }

  /**
   * Whether the output is marked busy.
   *
   * @returns Whether `aria-busy` is set.
   */
  async isBusy(): Promise<boolean> {
    return (await (await this.#output()).getAttribute('aria-busy')) === 'true';
  }

  /**
   * Whether Cancel shows.
   *
   * @returns Whether it shows.
   */
  async isCancelShown(): Promise<boolean> {
    return (await this.#cancel()) !== null;
  }

  /** Clicks Cancel. */
  async cancel(): Promise<void> {
    await (await this.#cancel())?.click();
  }

  /**
   * The notice strip's text.
   *
   * @returns The text; `null` when the strip is hidden.
   */
  async getNotice(): Promise<string | null> {
    const notice = await this.#notice();
    return notice === null ? null : (await notice.text()).trim();
  }

  /**
   * The table's grid.
   *
   * @returns The grid; `null` when no table shows.
   */
  async getGrid(): Promise<TmGridHarness | null> {
    return this.#grid();
  }

  /**
   * The table's headers.
   *
   * @returns The headers' texts; empty when no table shows.
   */
  async getHeaders(): Promise<string[]> {
    return (await (await this.#grid())?.getHeaderTexts()) ?? [];
  }

  /**
   * The table's rendered rows, as their cells' texts.
   *
   * @returns The rows.
   */
  async getRows(): Promise<string[][]> {
    const grid = await this.#grid();
    if (grid === null) {
      return [];
    }
    const count = await grid.getRenderedRowCount();
    const columns = (await grid.getHeaderTexts()).length;
    const rows: string[][] = [];
    for (let row = 0; row < count; row++) {
      const cells: string[] = [];
      for (let column = 0; column < columns; column++) {
        cells.push(await grid.getCellText(row, column));
      }
      rows.push(cells);
    }
    return rows;
  }

  /**
   * The footer's parts. Outside a widget the footer's box shows in every
   * state, and it is empty until a result is held.
   *
   * @returns Its parts; `null` when the host shows no footer or it is empty.
   */
  async getFooter(): Promise<TmReportHostFooter | null> {
    if ((await this.#footer()) === null || (await this.#updated()) === null) {
      return null;
    }
    const text = async (locator: () => Promise<{ text(): Promise<string> } | null>): Promise<string | null> => {
      const element = await locator();
      return element === null ? null : (await element.text()).trim();
    };
    const stale = await this.#stale();
    return {
      rows: await text(this.#rows),
      updated: (await text(this.#updated)) ?? '',
      stale: stale === null ? null : await stale.getAttribute('aria-label'),
      totalsOmitted: await text(this.#totals),
    };
  }

  /**
   * The footer's pager.
   *
   * @returns The pager; `null` on one page.
   */
  async getPager(): Promise<TmPagerHarness | null> {
    return this.#pager();
  }
}
