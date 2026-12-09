// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ComponentHarness } from '@angular/cdk/testing';

// The import result view, the search page's import dialog's last step and
// the Imports page's result: the running bar and its line, a completed import's counts
// and child counts, a failed import's count of errors, the rows saved
// before a stop or a failure, and the table of errors or warnings with the
// count of the rest.

/** One line of the import result's table: an error, or a completed import's warning. */
export interface TmImportResultLine {
  /** The sheet's name; empty when the line names none. */
  readonly sheet: string;
  /** The Excel row; empty when the line names none. */
  readonly row: string;
  /** The column's letter, with its header when the file has one; empty when the line names none. */
  readonly column: string;
  /** What is wrong. */
  readonly message: string;
}

/**
 * Harness for `tm-import-result-view`, what an import came to.
 *
 * @example
 * ```ts
 * const result = await loader.getHarness(TmImportResultHarness);
 * expect(await result.getErrors()).toBe('2 errors');
 * expect((await result.getLines())[0]).toEqual({ sheet: 'Customers', row: '3', column: 'B (Name)', message: 'Required' });
 * ```
 */
export class TmImportResultHarness extends ComponentHarness {
  /** The selector of the `tm-import-result-view` element. */
  static hostSelector = 'tm-import-result-view';

  /**
   * Whether the import still runs, which its bar shows.
   *
   * @returns Whether it does.
   */
  async isRunning(): Promise<boolean> {
    return (await this.locatorForOptional('tm-progress-bar')()) !== null;
  }

  /**
   * What a running import's line shows, such as "Importing… 40%": the live
   * region's "Importing…" and the percent beside it.
   *
   * @returns The line, or `null` while the import does not run.
   */
  async getRunning(): Promise<string | null> {
    return this.#text('[data-tm-import-running]');
  }

  /**
   * What the running line's polite live region says, which a percent change never changes.
   *
   * @returns The text, or `null` while the import does not run.
   */
  async getRunningAnnouncement(): Promise<string | null> {
    return this.#text('[data-tm-import-running] [role="status"]');
  }

  /**
   * A completed import's counts, such as "2 added, 1 updated".
   *
   * @returns The counts, or `null` for a failed import or none yet.
   */
  async getCounts(): Promise<string | null> {
    return this.#text('[data-tm-import-counts]');
  }

  /**
   * A completed import's child rows' counts, shown when any child row changed.
   *
   * @returns The counts, or `null` when none show.
   */
  async getChildren(): Promise<string | null> {
    return this.#text('[data-tm-import-children]');
  }

  /**
   * A failed import's count of errors, such as "2 errors".
   *
   * @returns The count, or `null` for a completed import or none yet.
   */
  async getErrors(): Promise<string | null> {
    return this.#text('[data-tm-import-errors]');
  }

  /**
   * The lines naming the rows saved before the import stopped or failed.
   *
   * @returns The lines, in order.
   */
  async getCommitted(): Promise<string[]> {
    const lines = await this.locatorForAll('[data-tm-import-committed]')();
    return Promise.all(lines.map(async (line) => (await line.text()).trim()));
  }

  /**
   * Whether the table lists a completed import's warnings, under their heading.
   *
   * @returns Whether it does.
   */
  async hasWarnings(): Promise<boolean> {
    return (await this.locatorForOptional('[data-tm-import-warnings]')()) !== null;
  }

  /**
   * The table's lines: the errors, or a completed import's warnings; the first ones only.
   *
   * @returns The lines, in order.
   */
  async getLines(): Promise<TmImportResultLine[]> {
    const cells = await this.locatorForAll('[data-tm-import-table] tbody td')();
    const texts = await Promise.all(cells.map(async (cell) => (await cell.text()).trim()));
    // Each line is four cells: the sheet, the row, the column and the message.
    return Array.from({ length: texts.length / 4 }, (_, index) => {
      const [sheet = '', row = '', column = '', message = ''] = texts.slice(index * 4, index * 4 + 4);
      return { sheet, row, column, message };
    });
  }

  /**
   * The count of the errors or warnings past the listed ones, such as "and 5 more".
   *
   * @returns The line, or `null` when every one is listed.
   */
  async getMore(): Promise<string | null> {
    return this.#text('[data-tm-import-more]');
  }

  /**
   * Whether Copy errors shows: it does under a failed import's errors.
   *
   * @returns Whether it does.
   */
  async hasCopy(): Promise<boolean> {
    return (await this.locatorForOptional('tm-copy-button')()) !== null;
  }

  /**
   * An element's trimmed text.
   *
   * @param selector - The element's selector.
   * @returns The text, or `null` when no such element shows.
   */
  async #text(selector: string): Promise<string | null> {
    const element = await this.locatorForOptional(selector)();
    return element === null ? null : (await element.text()).trim();
  }
}
