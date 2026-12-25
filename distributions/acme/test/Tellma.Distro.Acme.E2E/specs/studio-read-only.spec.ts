// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, blockServiceWorker, expect, test } from '../support/acme';
import { clientHeader, reportId, SALES_BY_CENTER } from '../support/reports';

// The studio of a report its viewer may not edit (spec 0034 §12.1), whose
// definition is there to read and to copy. A real mouse drags over the text,
// since which elements a drag selects in is each engine's own: a selection
// made by script would prove only that the styles allow one.

/**
 * Drags the mouse over an element's text, from its start edge to its end
 * edge along its middle, and reads what the drag selected.
 *
 * @param page - The page.
 * @param target - The element.
 * @returns The selected text: a text box's own selection, else the page's.
 */
async function dragOver(page: Page, target: Locator): Promise<string> {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const middle = box.y + Math.min(box.height / 2, 14);
  await page.mouse.move(box.x + 1, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, middle, { steps: 5 });
  await page.mouse.move(box.x + box.width - 1, middle, { steps: 5 });
  await page.mouse.up();
  return target.evaluate((element) =>
    element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
      ? element.value.slice(element.selectionStart ?? 0, element.selectionEnd ?? 0)
      : (getSelection()?.toString().trim() ?? ''),
  );
}

test.describe('the studio of a report the user may not edit', () => {
  // The studio's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test("a mouse drag selects a term's expression, the filter and the title @cross-engine", async ({
    page,
    browserName,
  }) => {
    // The other engines boot the app cold.
    test.slow(browserName !== 'chromium');
    await signInAs(page, ACME_PRINCIPALS.sales);
    const id = await reportId(page, await clientHeader(page), SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}/studio`);
    const definition = page.locator('tm-studio-definition');
    await expect(page.locator('.tm-report-studio__notice')).toBeVisible({
      timeout: 30_000,
    });

    // --- A term, whose text is in the button that opens it: WebKit starts no selection inside a button ---
    const term = definition
      .locator('tm-studio-terms[data-list="measures"] .tm-studio-terms__open')
      .first();
    await expect(term).toBeVisible();
    if (browserName !== 'webkit') {
      for (const part of ['.tm-studio-terms__label', '.tm-studio-terms__expr']) {
        expect
          .soft(await dragOver(page, term.locator(part)), `the term's ${part}`)
          .toBe('sum(Amount)');
      }
    }

    // --- The open term's box, which holds the same expression in every engine; a drag in the button may have opened it ---
    // A click the drag ended in opens or closes the box in the next render: read what it left once that has passed.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    if ((await term.getAttribute('aria-expanded')) !== 'true') {
      await term.click();
    }
    const expression = definition.locator('tm-studio-item-editor textarea').first();
    await expect(expression).toHaveValue('sum(Amount)');
    expect.soft(await dragOver(page, expression), "the open term's box").toBe('sum(Amount)');

    // --- An expression, and a text field ---
    const filter = definition.locator('[data-section="filter"] textarea');
    expect
      .soft(await dragOver(page, filter), 'the expression')
      .toBe('year(Invoice.PostingDate) = @Year');
    const title = definition.locator('[data-section="general"] input').first();
    const text = await title.inputValue();
    expect(text).not.toBe('');
    expect.soft(await dragOver(page, title), 'the text field').toBe(text);
  });
});
