// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  ENTITY_TEXT,
  animationsFinished,
  expressionEditor,
  fillChecked,
  openFilters,
  settleSearch,
} from '../support/entity';
import { openStudio } from '../support/reports';
import { boxes } from '../support/shell';

// The expression editor's fixed geometry (spec 0029 §10.3, §18 stable
// layout), in the Customers page's Filters popup: the editor's box, its
// status line, the popup's buttons and the popup itself keep one box whether
// the filter has no problem, five problems, four parameters, or more lines
// than the editor's rows, which scroll inside it. Both projects run it, so
// it holds in each direction. The report studio's filter (spec 0034 §12.5)
// keeps one box too for no parameter and four, and its Parameters section
// shows its hint for none and a card for each of the four, in the filter's
// order; the studio sets no chip row on its editors, so its cards stand for
// the chips there.

/** The parts whose boxes never move: the popup, the editor's box and status line, and the buttons. */
const MEASURED = [
  '.tm-popover__panel:has(tm-search-filters-form)',
  'tm-search-filters-form .tm-expression-editor__box',
  'tm-search-filters-form .tm-expression-editor__status',
  'tm-search-filters-form [data-tm-filters-clear]',
  'tm-search-filters-form [data-tm-filters-apply]',
].join(', ');

/** Five unknown properties: the status line names the first and counts four more. */
const FIVE_PROBLEMS = 'Foo1 = 1 and Foo2 = 2 and Foo3 = 3 and Foo4 = 4 and Foo5 = 5';

/** Four parameters. */
const FOUR_PARAMETERS =
  'CreditLimit > @Low and CreditLimit < @High and Code = @Code and IsActive = @Active';

/** More lines than the editor's three rows. */
const SIX_LINES =
  "Code = 'C-001'\nor Code = 'C-002'\nor Code = 'C-003'\nor Code = 'C-004'\nor Code = 'C-005'\nor Code = 'C-006'";

test.describe('expression editor geometry', () => {
  // The studio's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test('one box for no problem, five problems, four parameters and more lines than its rows', async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.user);
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    const parts = expressionEditor(await openFilters(page));
    await animationsFinished(page);

    // --- No problem ---
    await fillChecked(page, parts, "Code = 'C-001'", lang);
    await expect(parts.status).toHaveText(ENTITY_TEXT[lang].noProblems);
    const resting = await boxes(page, MEASURED);
    expect(Object.keys(resting)).toHaveLength(5);

    // --- Five problems: the first named, four more counted ---
    await fillChecked(page, parts, FIVE_PROBLEMS, lang);
    await expect(parts.more).toHaveText(/\+\s*[4٤]/u);
    expect(await boxes(page, MEASURED), 'five problems').toEqual(resting);

    // --- Four parameters ---
    await fillChecked(page, parts, FOUR_PARAMETERS, lang);
    expect(await boxes(page, MEASURED), 'four parameters').toEqual(resting);

    // --- Six lines scroll inside the three rows ---
    await fillChecked(page, parts, SIX_LINES, lang);
    await expect(parts.status).toHaveText(ENTITY_TEXT[lang].noProblems);
    expect(await boxes(page, MEASURED), 'six lines').toEqual(resting);
    expect(
      await parts.textarea.evaluate((element) => element.scrollHeight > element.clientHeight),
    ).toBe(true);
  });

  test("the studio's filter keeps its box's size for no parameter and four, each parameter a card", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    await openStudio(page, 'acme.SalesInvoiceLine');
    const filter = page.locator('tm-studio-definition [data-section="filter"]');
    const parameters = page.locator('tm-studio-definition [data-section="parameters"]');
    const parts = expressionEditor(filter);
    const measured = [
      'tm-studio-definition [data-section="filter"] .tm-expression-editor__box',
      'tm-studio-definition [data-section="filter"] .tm-expression-editor__status',
    ].join(', ');

    // --- No parameter: the hint, no card ---
    await parts.textarea.fill('Amount > 0');
    await expect(parameters.locator('.tm-studio-definition__hint')).toBeVisible();
    await expect(parameters.locator('.tm-studio-parameters__card')).toHaveCount(0);
    await animationsFinished(page);
    // The cards come before the filter, so it moves down as they come: its size is what holds.
    const sizes = async (): Promise<Record<string, { width: number; height: number }>> =>
      Object.fromEntries(
        Object.entries(await boxes(page, measured)).map(([key, box]) => [
          key,
          { width: box.width, height: box.height },
        ]),
      );
    const resting = await sizes();
    expect(Object.keys(resting)).toHaveLength(2);

    // --- Four parameters: a card each, in the filter's order, and the editor's box holds ---
    await parts.textarea.fill(
      'Amount > @Low and Amount < @High and Description = @Text and Invoice.PostingDate >= @From',
    );
    await expect(parameters.locator('.tm-studio-parameters__key')).toHaveText([
      '@Low',
      '@High',
      '@Text',
      '@From',
    ]);
    await expect(parameters.locator('.tm-studio-definition__hint')).toHaveCount(0);
    await animationsFinished(page);
    expect(await sizes(), 'four parameters').toEqual(resting);
  });
});
