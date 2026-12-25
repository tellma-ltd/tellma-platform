// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  REPORT_TEXT,
  chooseMenuItem,
  clientHeader,
  deleteReports,
  focusField,
  freshTitle,
  openStudio,
  pivotGrid,
  reportSettled,
  studioItems,
  tabTo,
} from '../support/reports';

// The studio from the keyboard alone (spec 0034 §12.5, §15's WCAG row): the
// report type's segments take the arrows; Enter on a field of the field
// tree opens its "Add to" menu, whose arrows and Enter add it to the
// pivot's rows or measures; the reorder handle moves a measure with
// Alt+ArrowUp; Enter on Save saves the pivot, which then draws its rows.
// The segments, the title, the handle and Save are each reached with Tab,
// so one out of the tab order fails the flow.

test.describe('studio keyboard', () => {
  // The studio's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  let client = '';
  let saved: number[] = [];

  test.beforeEach(async ({ page, cast }) => {
    saved = [];
    await signInAs(page, cast.admin);
    client = await clientHeader(page);
  });

  test.afterEach(async ({ page }) => {
    await deleteReports(page, client, saved);
  });

  test('a pivot is built with "Add to…" and the reorder handle, and saved, from the keyboard', async ({
    page,
    lang,
  }) => {
    const text = REPORT_TEXT[lang];
    await openStudio(page, 'acme.SalesInvoiceLine');

    // --- The report type: the arrows move the checked segment to Pivot ---
    const kinds = page.locator('tm-studio-definition').getByRole('radiogroup');
    const radios = kinds.getByRole('radio');
    // The definition column renders after the field tree: wait for its checked segment.
    await expect(kinds.locator('input:checked')).toHaveCount(1);
    const names = await radios.evaluateAll((elements) =>
      elements.map(
        (element) =>
          element.getAttribute('aria-label') ?? element.closest('label')?.textContent?.trim() ?? '',
      ),
    );
    const from = await radios.evaluateAll((elements) =>
      elements.findIndex((element) => (element as HTMLInputElement).checked),
    );
    const to = names.indexOf(text.kinds.Pivot);
    expect(to, JSON.stringify(names)).toBeGreaterThan(from);
    // The radio group's one tab stop is its checked segment.
    await tabTo(page, 'tm-studio-definition input[type="radio"]:checked');
    for (let step = from; step < to; step++) {
      await page.keyboard.press('ArrowDown');
      await expect(radios.nth(step + 1)).toBeChecked();
    }

    // --- The title, typed ---
    await tabTo(
      page,
      'tm-studio-definition [data-section="general"] input:not([type="radio"])',
      'Shift+Tab',
    );
    await page.keyboard.type(freshTitle('Keyboard pivot'));

    // --- Center to the rows; Amount's sum and the descriptions' count to the measures ---
    await focusField(page, 'Center');
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, text.addTo.rows);
    await expect(studioItems(page, 'rows')).toHaveCount(1);
    await focusField(page, 'Amount');
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, text.addTo.measures);
    await focusField(page, 'Description');
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, text.addTo.measuresCount);
    const measures = studioItems(page, 'measures');
    await expect(measures).toHaveCount(2);
    const before = await measures.allTextContents();

    // --- The second measure's handle: Alt+ArrowUp moves it first ---
    await tabTo(
      page,
      'tm-studio-terms[data-list="measures"] li:nth-of-type(2) .tm-reorder-list__handle',
    );
    await page.keyboard.press('Alt+ArrowUp');
    await expect(measures).toHaveText([before[1]!, before[0]!]);
    // The handle keeps the focus as its item moves.
    await expect(
      page.locator('tm-studio-terms[data-list="measures"] .tm-reorder-list__handle').first(),
    ).toBeFocused();

    // --- Enter on Save saves; the saved pivot draws its rows ---
    // Save sits in the page's header, before the studio's columns.
    await tabTo(page, 'main [data-tm-action="details.save"]', 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/1\/reports\/\d+\/studio(?:$|[?#])/);
    const id = Number(/\/reports\/(\d+)\/studio/.exec(page.url())![1]);
    saved.push(id);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page).locator('tbody tr').first()).toBeVisible();
  });
});
