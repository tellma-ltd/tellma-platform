// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { saveSteppingUp, withPasskey } from '../support/admin';
import { type AcmeLanguage, expect, test } from '../support/acme';
import { DETAILS } from '../support/details';

// The roles page against the real server (spec 0032 §5.3, §14): the
// steward adds a permission to read customers to a new role, types a filter
// in the Filter cell's pane, which spills past the grid's bottom edge and
// which the server checks live as a role save would, first finding a
// problem and then none, commits it to the cell, then saves. A role's save is a sensitive securable's (spec 0014 §4.3), held to
// the step-up bar, which this suite's email-code sign-in does not reach: so
// the first Save asks for the stronger sign-in, which the steward's passkey
// answers, and the edit comes back and saves.
// Each run saves a role of its own, named by the clock. Both projects run
// it, each with a steward whose account reads its language.

/** The role page's words the flow matches, in a project's language. */
interface RolesText {
  /** The customers' resource label. */
  readonly customers: string;
  /** The Read action's label. */
  readonly read: string;
  /** The expression editor's status when the check finds nothing wrong. */
  readonly noProblems: string;
}

/** The words in each language, as the server's labels and the platform's strings word them. */
const ROLES_TEXT: Readonly<Record<AcmeLanguage, RolesText>> = {
  en: {
    customers: 'Customers',
    read: 'Read',
    noProblems: 'No problems',
  },
  ar: {
    customers: 'العملاء',
    read: 'قراءة',
    noProblems: 'لا توجد مشكلات',
  },
};

/** A filter that names no field of a customer. */
const BAD_FILTER = 'Nmae = 1';

/** A filter the server accepts on customers. */
const GOOD_FILTER = 'CreditLimit > 0';

test.describe('roles', () => {
  test('saves a role with a filtered permission checked live, after stepping up', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ROLES_TEXT[lang];
    // The warm-up, the passkey and the second sign-in come before the flow itself.
    test.slow();
    await withPasskey(page, cast.steward, '/1/roles/new');
    await page.locator('[data-tm-field="Name"] input').first().fill(`E2E role ${Date.now()}`);

    // --- The pair: customers, on the placeholder row's Resource cell, then Read ---
    const permissions = page.locator('tm-role-permissions');
    const placeholder = permissions.locator('.tm-grid__row--placeholder');
    // Enter opens the cell's picker: the status column comes first.
    await placeholder.locator('[role="gridcell"]').nth(1).click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${words.customers}`, 'u') })
      .first()
      .click();
    const row = permissions.locator('[role="row"]').filter({ hasText: words.customers }).first();
    await expect(row).toBeVisible();
    await row.locator('[role="gridcell"]').nth(2).click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${words.read}`, 'u') })
      .first()
      .click();
    await expect(row.locator('[role="gridcell"]').nth(2)).toContainText(words.read);

    // --- The completed pair's row-end link fits its column: the row's cells keep the grid's row height ---
    const endCell = row.locator('[data-tm-endcell]');
    await expect(endCell.locator('a[href]')).toBeVisible();
    const rowHeight = (await placeholder.locator('[role="gridcell"]').nth(3).boundingBox())?.height;
    expect(rowHeight).toBeGreaterThan(0);
    expect((await endCell.boundingBox())?.height).toBe(rowHeight);
    expect((await row.locator('[role="gridcell"]').nth(3).boundingBox())?.height).toBe(rowHeight);

    // --- The filter: typed in the pane, checked live, then committed ---
    const grid = permissions.locator('[role="grid"]').first();
    const before = (await grid.boundingBox())!;
    await row.locator('[role="gridcell"]').nth(3).click();
    await page.keyboard.press('Enter');
    const pane = page.locator('[data-tm-popup]');
    const editor = pane.locator('textarea.tm-expression-editor__input');
    await expect(editor).toBeVisible();
    // The pane spills past the grid's bottom edge, drawn over what follows, and the grid keeps its height.
    const paneBox = (await pane.boundingBox())!;
    const gridBox = (await grid.boundingBox())!;
    expect(paneBox.y + paneBox.height).toBeGreaterThan(gridBox.y + gridBox.height);
    expect(gridBox.height).toBe(before.height);
    const unclipped = await pane.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.bottom - 4);
      return top !== null && element.contains(top);
    });
    expect(unclipped).toBe(true);
    await editor.fill(BAD_FILTER);
    await expect(editor).toHaveAttribute('aria-invalid', 'true');
    await editor.fill(GOOD_FILTER);
    await expect(pane.locator('.tm-expression-editor__status-text')).toHaveText(words.noProblems);
    await expect(editor).not.toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Control+Enter');
    await expect(pane).toBeHidden();
    await expect(row.locator('[role="gridcell"]').nth(3)).toContainText(GOOD_FILTER);

    // --- Save: refused until the session steps up, then saved, and the filter stays on its row ---
    expect((await saveSteppingUp(page, 'roles', lang)).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeFocused();
    await expect(page).not.toHaveURL(/\/roles\/new/);
    await expect(permissions.locator('[role="row"]').filter({ hasText: GOOD_FILTER })).toHaveCount(
      1,
    );
  });

  // Drift needs a role whose Name3 filter was saved while the tenant had a
  // third language, which is then removed: adding and removing a language
  // reshapes every name field of a tenant, and the run's two tenants are
  // shared by flows that type into those fields in parallel.
  test.fixme('marks the drift of a filter saved under a language the tenant has since removed (waits for a development tenant of its own, or a nightly project with one worker)', () => {});
});
