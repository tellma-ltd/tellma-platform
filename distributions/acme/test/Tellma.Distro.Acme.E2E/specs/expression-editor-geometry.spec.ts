// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ENTITY_TEXT,
  animationsFinished,
  expressionEditor,
  fillChecked,
  openFilters,
  settleSearch,
} from '../support/entity';
import { boxes } from '../support/shell';

// The expression editor's fixed geometry (spec 0029 §10.3, §18 stable
// layout), in the Customers page's Filters popup: the editor's box, its
// status line, the popup's buttons and the popup itself keep one box whether
// the filter has no problem, five problems, four parameters, or more lines
// than the editor's rows, which scroll inside it. Both projects run it, so
// it holds in each direction.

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
});
